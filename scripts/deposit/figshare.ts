/**
 * Figshare adapter — SPEC-006 §6, Phase 2 (first mirror: UK public server,
 * HTTPS REST, personal token).
 *
 * Transport contract (§7): this module is the whole `scripts/deposit/`
 * target. Both runners — the GitHub Action on `release: published` and the
 * local `pnpm run deposit` — call `depositToFigshare` with the same IR, so a
 * local replay reproduces the CI deposit byte-for-byte (§9).
 *
 * Typing source: the Figshare OpenAPI description (`ArticleCreate` and
 * friends), vendored as `scripts/schemas/figshare-article.schema.json`.
 * The endpoint sequence is the documented one:
 *
 *   POST /account/articles                     → { entity_id, location }
 *   POST /account/articles/{id}/files          → { location }   (name, size, md5)
 *   GET  {location}                            → { id?, upload_url?, parts[] }
 *   PUT  {upload_url}/{partNo}                 → 2xx            (binary, no auth header)
 *   POST /account/articles/{id}/files/{fileId} → 202            (complete)
 *   POST /account/articles/{id}/publish        → 201
 *   GET  /articles/{id}                        → { doi, url_public_html }
 *
 * Two properties are load-bearing and enforced here, not remembered:
 *
 *   1. ALL-OR-NOTHING (§8.4): the payload is rendered and schema-validated
 *      BEFORE any network call, and every file of the release set is resolved
 *      before the article exists. A payload that fails validation — or a
 *      release asset that is missing — deposits nothing.
 *   2. NO GUESSED IDS: the license integer comes from the live
 *      `GET /licenses` list, matched exactly against the SPDX id of
 *      `package.json`; no match means the field is omitted, never invented.
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { basename } from 'path';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import type { ReleaseMetadata } from '../tasks/citation.js';
import type { PackageMetadata } from '../types.js';
import { FIGSHARE_TARGET, mirrorMarker, type DepositEntry, type DepositFileRecord } from './registry.js';
import { FigshareHttpError, type HttpResponse, type HttpTransport } from './transport.js';

// The provenance marker is a deposit-module constant (SPEC-006 §6), not a
// Figshare one: every mirror stamps the same `omega-pcf mirror v<version>`
// line so the idempotency guard means the same thing on every target.
export { mirrorMarker };

/** The public Figshare API (servers[0] of the OpenAPI description). */
export const FIGSHARE_API_BASE = 'https://api.figshare.com/v2';

const PAYLOAD_SCHEMA = 'scripts/schemas/figshare-article.schema.json';

/**
 * Canonical `metadata.resourceType` → Figshare's `ArticleCreate.defined_type`
 * (SPEC-006 §10.1). The same deliberate two-file edit as the Zenodo map: the
 * raw vocabulary lives in `package-metadata.schema.json`, the target
 * vocabulary here and in the vendored enum of `figshare-article.schema.json`.
 *
 * `defined_type` is a STRING on the create body; the numeric `item_type` 12
 * is a search/query parameter and is never posted to `POST /account/articles`.
 */
export const FIGSHARE_DEFINED_TYPES: Record<PackageMetadata['resourceType'], string> = {
  preprint: 'preprint'
};

export interface FigshareAuthor {
  first_name: string;
  last_name: string;
  name: string;
  orcid_id?: string;
}

export interface FigshareRelatedMaterial {
  identifier: string;
  identifier_type: 'DOI';
  relation: string;
  title: string;
}

/** The rendered `ArticleCreate` body — validated against the vendored schema. */
export interface FigshareArticlePayload {
  title: string;
  description: string;
  defined_type: string;
  keywords: string[];
  references?: string[];
  authors: FigshareAuthor[];
  license?: number;
  related_materials?: FigshareRelatedMaterial[];
}

export interface FigshareLicense {
  value: number;
  name: string;
  url: string;
}

/** A local file of the release set, with its client-side checksum (§6 upload). */
export interface UploadFile {
  name: string;
  size: number;
  md5: string;
  bytes: Buffer;
}

export interface DepositToFigshareRequest {
  ir: ReleaseMetadata;
  token: string;
  transport: HttpTransport;
  /** Release assets to upload (`.release-it.ts` `github.assets`). */
  files: string[];
  apiBase?: string;
}

export interface DepositOutcome {
  entry: DepositEntry;
  /** `true` when the mirror for this version already existed — nothing was created. */
  skipped: boolean;
}

/* ------------------------------------------------------------------ render */

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Render the IR into Figshare's create body. Pure: no network, no fs.
 *
 * `references` carries only real URLs (the target's field is a link list);
 * the bibliography stays in CITATION.cff / .zenodo.json, which are other
 * adapters' outputs and are never read here (§4.4).
 */
export function buildArticlePayload(ir: ReleaseMetadata): FigshareArticlePayload {
  const definedType = FIGSHARE_DEFINED_TYPES[ir.resourceType];
  if (!definedType) {
    throw new Error(
      `no Figshare defined_type for metadata.resourceType "${String(ir.resourceType)}" — ` +
        'extend FIGSHARE_DEFINED_TYPES and the enum in scripts/schemas/figshare-article.schema.json (SPEC-006 §10.1)'
    );
  }

  const payload: FigshareArticlePayload = {
    title: ir.title,
    description: [
      `<p>${escapeHtml(ir.abstract)}</p>`,
      `<p>${mirrorMarker(ir.version)} — mirrored from ${escapeHtml(ir.repositoryCode)}` +
        `${ir.doi ? ` · concept DOI ${escapeHtml(ir.doi)}` : ''}</p>`
    ].join('\n'),
    defined_type: definedType,
    keywords: [...ir.keywords],
    authors: ir.authors.map(author => ({
      first_name: author['given-names'],
      last_name: author['family-names'],
      name: `${author['given-names']} ${author['family-names']}`.trim(),
      ...(author.orcid ? { orcid_id: author.orcid.replace(/^https?:\/\/(dx\.)?orcid\.org\//, '') } : {})
    })),
    references: ir.repositoryCode ? [ir.repositoryCode] : undefined
  };

  if (ir.doi) {
    payload.related_materials = [
      {
        identifier: ir.doi,
        identifier_type: 'DOI',
        // The mirror and the Zenodo record are the same work, not versions of
        // one another: the Zenodo version chain is system-managed (§11.2.2).
        relation: 'IsIdenticalTo',
        title: ir.title
      }
    ];
  }

  return payload;
}

let payloadValidator: ValidateFunction | undefined;
let payloadAjv: Ajv | undefined;

/**
 * The §8.4 gate: a payload that fails here never reaches the network.
 * Throws with the ajv text so the failure names the field.
 */
export function validateArticlePayload(payload: unknown): FigshareArticlePayload {
  if (!payloadValidator) {
    const ajv = new Ajv({ allErrors: true, strict: false });
    (addFormats as unknown as (instance: Ajv) => Ajv)(ajv);
    payloadValidator = ajv.compile(JSON.parse(readFileSync(PAYLOAD_SCHEMA, 'utf8')) as object);
    payloadAjv = ajv;
  }
  if (!payloadValidator(payload)) {
    throw new Error(
      `figshare payload failed ${PAYLOAD_SCHEMA} validation — nothing was deposited:\n    ` +
        (payloadAjv?.errorsText(payloadValidator.errors, { separator: '\n    ' }) ?? 'unknown error')
    );
  }
  return payload as FigshareArticlePayload;
}

/* ----------------------------------------------------------------- license */

/** Lower-case, non-alphanumerics as separators: `CC-BY-4.0` → `cc by 4 0`. */
function licenseTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** The creativecommons.org license path, when the string is such a URL. */
function licenseUrlKey(value: string): string | undefined {
  const match = /^https?:\/\/creativecommons\.org\/licenses\/([^?#]*)/i.exec(value.trim());
  if (!match) return undefined;
  return match[1].replace(/[^a-z0-9]+/g, '').replace(/\/$/, '');
}

/**
 * Resolve `package.json` `license` (SPDX) to Figshare's integer license id.
 *
 * Two exact matches, no fuzzy scoring and no hardcoded id: the SPDX token set
 * must equal the license name's token set, or the normalized SPDX id must end
 * with the creativecommons path of the license URL (`cc-by-4.0` ⊃ `by/4.0`).
 * No match — or two matches — returns `undefined` and the field is omitted,
 * which leaves Figshare's own default: an id is never guessed (§7).
 */
export function resolveLicenseId(license: string, licenses: FigshareLicense[]): number | undefined {
  const spdx = licenseTokens(license);
  if (spdx.length === 0) return undefined;

  const matches = licenses.filter(candidate => {
    const byName = licenseTokens(candidate.name);
    if (byName.length === spdx.length && byName.every((token, index) => token === spdx[index])) {
      return true;
    }
    const urlKey = licenseUrlKey(candidate.url);
    return urlKey !== undefined && urlKey.length > 0 && spdx.join('').endsWith(urlKey);
  });

  const values = [...new Set(matches.map(match => match.value))];
  return values.length === 1 ? values[0] : undefined;
}

/* ------------------------------------------------------------------ files */

/** Read one release asset with the md5 Figshare's initiate call requires. */
export function readUploadFile(path: string): UploadFile {
  if (!existsSync(path)) {
    throw new Error(
      `release asset missing: ${path} — a deposit uploads the whole release asset set or nothing`
    );
  }
  const bytes = readFileSync(path);
  return {
    name: basename(path),
    size: bytes.byteLength,
    md5: createHash('md5').update(bytes).digest('hex'),
    bytes
  };
}

/* ----------------------------------------------------------------- client */

interface ArticleSummary {
  id: number;
  title: string;
}

interface ArticleDetail extends ArticleSummary {
  description?: string;
  doi?: string;
  url_public_html?: string;
}

interface PrivateFileRecord {
  id: number;
  name: string;
  computed_md5?: string;
  supplied_md5?: string;
}

interface UploadInfo {
  id?: number;
  upload_url?: string;
  parts: { partNo: number; startOffset: number; endOffset: number }[];
}

class FigshareClient {
  private readonly base: string;

  constructor(
    private readonly token: string,
    private readonly transport: HttpTransport,
    apiBase: string = FIGSHARE_API_BASE
  ) {
    this.base = apiBase.replace(/\/$/, '');
  }

  private auth(): Record<string, string> {
    return { Authorization: `token ${this.token}`, 'Content-Type': 'application/json' };
  }

  private async send(
    operation: string,
    method: string,
    url: string,
    body?: unknown,
    headers?: Record<string, string>
  ): Promise<HttpResponse> {
    const response = await this.transport.request({
      method,
      url,
      headers: headers ?? this.auth(),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      throw new FigshareHttpError(operation, response.status, response.body);
    }
    return response;
  }

  private static json<T>(response: HttpResponse, operation: string): T {
    if (!response.body) return {} as T;
    try {
      return JSON.parse(response.body) as T;
    } catch {
      throw new Error(`${operation} returned a body that is not JSON: ${response.body.slice(0, 200)}`);
    }
  }

  async searchArticles(): Promise<ArticleSummary[]> {
    const response = await this.send('search own articles', 'POST', `${this.base}/account/articles/search`, {
      limit: 1000,
      order: 'published_date',
      order_direction: 'desc'
    });
    return FigshareClient.json<ArticleSummary[]>(response, 'search own articles');
  }

  async getOwnArticle(id: number): Promise<ArticleDetail> {
    const response = await this.send(`read article ${id}`, 'GET', `${this.base}/account/articles/${id}`);
    return FigshareClient.json<ArticleDetail>(response, `read article ${id}`);
  }

  async listFiles(id: number): Promise<PrivateFileRecord[]> {
    const response = await this.send(`list files of ${id}`, 'GET', `${this.base}/account/articles/${id}/files`);
    return FigshareClient.json<PrivateFileRecord[]>(response, `list files of ${id}`);
  }

  async listLicenses(): Promise<FigshareLicense[]> {
    const response = await this.send('list licenses', 'GET', `${this.base}/licenses`);
    return FigshareClient.json<FigshareLicense[]>(response, 'list licenses');
  }

  async createArticle(payload: FigshareArticlePayload): Promise<number> {
    const response = await this.send('create article', 'POST', `${this.base}/account/articles`, payload);
    const created = FigshareClient.json<{ entity_id?: number; id?: number }>(response, 'create article');
    const id = created.entity_id ?? created.id;
    if (typeof id !== 'number') {
      throw new Error(`create article returned no entity_id: ${response.body.slice(0, 200)}`);
    }
    return id;
  }

  async publish(articleId: number): Promise<void> {
    // No body: the swagger documents `POST .../publish` with an empty request.
    await this.send(`publish article ${articleId}`, 'POST', `${this.base}/account/articles/${articleId}/publish`);
  }

  async getPublishedArticle(id: number): Promise<ArticleDetail> {
    const response = await this.send(`read published article ${id}`, 'GET', `${this.base}/articles/${id}`);
    return FigshareClient.json<ArticleDetail>(response, `read published article ${id}`);
  }

  /**
   * Best-effort removal of a draft we created but could not publish, so an
   * interrupted run leaves no orphan behind (the same housekeeping §11.9 R4
   * asks of the Zenodo draft). Never replaces the original error.
   */
  async discardDraft(articleId: number, cause: unknown): Promise<void> {
    try {
      await this.send(`discard draft ${articleId}`, 'DELETE', `${this.base}/account/articles/${articleId}`);
      console.warn(`  ! discarded unpublished Figshare draft ${articleId} after: ${String(cause)}`);
    } catch (cleanupError) {
      console.warn(
        `  ! Figshare draft ${articleId} may still exist — publish or delete it manually ` +
          `(cleanup failed: ${String(cleanupError)})`
      );
    }
  }

  /** The documented multi-part upload: initiate → parts → PUT → complete. */
  async uploadFile(articleId: number, file: UploadFile): Promise<DepositFileRecord> {
    const initiated = await this.send(
      `initiate upload of ${file.name}`,
      'POST',
      `${this.base}/account/articles/${articleId}/files`,
      { name: file.name, size: file.size, md5: file.md5 }
    );
    const { location } = FigshareClient.json<{ location?: string }>(initiated, `initiate upload of ${file.name}`);
    if (!location) {
      throw new Error(`initiate upload of ${file.name} returned no location: ${initiated.body.slice(0, 200)}`);
    }

    const infoResponse = await this.send(`read upload info of ${file.name}`, 'GET', location);
    const info = FigshareClient.json<UploadInfo>(infoResponse, `read upload info of ${file.name}`);
    if (!Array.isArray(info.parts) || info.parts.length === 0) {
      throw new Error(`upload info of ${file.name} lists no parts: ${infoResponse.body.slice(0, 200)}`);
    }

    // PUTs go to the presigned upload host, WITHOUT the Authorization header:
    // signing the request again would break the signature. Sequential by
    // design, so a failure names the exact part.
    const uploadBase = (info.upload_url ?? location).replace(/\/$/, '');
    const parts = [...info.parts].sort((a, b) => a.partNo - b.partNo);
    for (const part of parts) {
      const slice = file.bytes.subarray(part.startOffset, part.endOffset + 1);
      const put = await this.transport.request({
        method: 'PUT',
        url: `${uploadBase}/${part.partNo}`,
        headers: { 'Content-Type': 'application/octet-stream' },
        body: slice
      });
      if (!put.ok) {
        throw new FigshareHttpError(`upload part ${part.partNo} of ${file.name}`, put.status, put.body);
      }
    }

    // The complete call needs the file id. The documented upload info carries
    // it; when a server response omits it, the article's file list is the
    // authoritative fallback (matched by name, the only unique key we have).
    let fileId = info.id;
    if (typeof fileId !== 'number') {
      const files = await this.listFiles(articleId);
      const match = files.find(candidate => candidate.name === file.name);
      if (!match) {
        throw new Error(`file ${file.name} is not in article ${articleId} after upload — cannot complete`);
      }
      fileId = match.id;
    }

    await this.send(`complete upload of ${file.name}`, 'POST', `${this.base}/account/articles/${articleId}/files/${fileId}`);
    return { name: file.name, id: fileId, md5: file.md5 };
  }
}

/* ------------------------------------------------------------- orchestrator */

/**
 * Deposit one release to Figshare.
 *
 * Order of operations is the §8.4 contract: render → validate → resolve the
 * release assets (all offline), THEN the read-only guard and license lookup,
 * and only then the first state-changing call. Every failure before
 * `POST /account/articles` leaves the target untouched; a failure after it
 * discards the draft we created.
 */
export async function depositToFigshare(request: DepositToFigshareRequest): Promise<DepositOutcome> {
  const { ir } = request;

  // Offline gate 1 — the payload (§8.4).
  const payload = validateArticlePayload(buildArticlePayload(ir));

  // Offline gate 2 — the whole release asset set, before anything exists.
  const files = request.files.map(readUploadFile);

  const client = new FigshareClient(request.token, request.transport, request.apiBase);
  const marker = mirrorMarker(ir.version);

  // Idempotency guard: never a second article for the same version (§11.6's
  // rule, applied to the mirror — a re-run or a duplicate trigger must exit 0).
  const existing = await findExistingMirror(client, payload.title, marker);
  if (existing) {
    const stored = await client.listFiles(existing.id);
    return {
      skipped: true,
      entry: {
        target: FIGSHARE_TARGET,
        version: ir.version,
        depositId: existing.id,
        ...(existing.doi ? { doi: existing.doi } : {}),
        ...(existing.url_public_html ? { url: existing.url_public_html } : {}),
        timestamp: new Date().toISOString(),
        files: stored.map(file => ({
          name: file.name,
          id: file.id,
          md5: file.computed_md5 ?? file.supplied_md5 ?? ''
        }))
      }
    };
  }

  // The license id comes from the target's own list — never from a guess.
  const licenseId = resolveLicenseId(normalizeLicense(ir.license), await client.listLicenses());
  const finalPayload =
    licenseId === undefined ? payload : validateArticlePayload({ ...payload, license: licenseId });
  if (licenseId === undefined) {
    console.warn(`  ! no exact Figshare license for "${normalizeLicense(ir.license)}" — omitting license (server default)`);
  }

  let articleId: number | undefined;
  try {
    articleId = await client.createArticle(finalPayload);
    console.log(`  ✓ Figshare article ${articleId} created (${payload.defined_type}).`);

    const uploaded: DepositFileRecord[] = [];
    for (const file of files) {
      uploaded.push(await client.uploadFile(articleId, file));
      console.log(`  ✓ uploaded ${file.name} (${file.size} bytes).`);
    }

    await client.publish(articleId);
    console.log(`  ✓ Figshare article ${articleId} published.`);

    const published = await client.getPublishedArticle(articleId);
    return {
      skipped: false,
      entry: {
        target: FIGSHARE_TARGET,
        version: ir.version,
        depositId: articleId,
        ...(published.doi ? { doi: published.doi } : {}),
        ...(published.url_public_html ? { url: published.url_public_html } : {}),
        timestamp: new Date().toISOString(),
        files: uploaded
      }
    };
  } catch (error) {
    if (articleId !== undefined) await client.discardDraft(articleId, error);
    throw error;
  }
}

/** `license` is a plain SPDX id in every family repository today; arrays are tolerated. */
function normalizeLicense(license: ReleaseMetadata['license']): string {
  return Array.isArray(license) ? String(license[0] ?? '') : String(license ?? '');
}

/**
 * Look for the mirror of this exact version among the account's own articles:
 * same title, and the provenance line in the description. Titles alone are
 * not enough — every version of the work shares one — so each title match is
 * read in full before it can be mistaken for this release.
 */
async function findExistingMirror(
  client: FigshareClient,
  title: string,
  marker: string
): Promise<ArticleDetail | undefined> {
  const candidates = (await client.searchArticles()).filter(article => article.title === title);
  for (const candidate of candidates.slice(0, 20)) {
    const detail = await client.getOwnArticle(candidate.id);
    if (typeof detail.description === 'string' && detail.description.includes(marker)) {
      return detail;
    }
  }
  return undefined;
}
