/**
 * Dataverse adapter — SPEC-006 §6, Phase 3 (native JSON API + runtime
 * `datasetSchema` validation) and §10.6 (versioned records).
 *
 * Dataverse is self-hosted software, so one adapter serves every instance of
 * the catalog in `scripts/deposit/targets.json` (HARVARD, DATAVERSENL,
 * RECHERCHEGOUVFR). The catalog maps id → `baseUrl` only: WHICH instances a
 * repository deposits to — and the `parent` collection, the dataset's `pid`
 * and an optional `subject` override — live in package.json
 * `metadata.deposits.dataverse` (SPEC-006 §10.6), so the enabled set is the
 * repository's own decision, not the shared catalog's. One dataset per
 * repository per instance: the first release creates it and auto-writes its
 * persistentId into package.json, every later release versions it. Each
 * instance is authenticated with its own per-user token
 * `DATAVERSE_<ID>_TOKEN` — enumerable from the environment locally (the
 * gitignored `.env`), resolved by name in CI, where GitHub cannot enumerate
 * secrets and therefore derives the name from the instance id (SPEC-006 §7).
 *
 * Endpoint sequence, all verified against the official guide
 * (https://guides.dataverse.org/en/latest/api/native-api.html):
 *
 *   GET  /api/dataverses/{parent}/datasetSchema         → the instance's own
 *        JSON Schema for a collection (the §6 "dynamic endpoint")
 *   GET  /api/search?q=<marker>&type=dataset            → idempotency guard
 *        (second layer: the pid flow of §10.6 makes it redundant in practice)
 *   GET  /api/licenses                                  → SPDX → license id
 *   POST /api/dataverses/{parent}/datasets              → { id, persistentId }
 *        (create — ONLY when the instance has no pid yet)
 *   GET  /api/datasets/:persistentId/?persistentId=…    → version state of the
 *        configured pid: DRAFT is reused, RELEASED opens the next draft
 *   POST /api/datasets/:persistentId/add                → 201 { id }  (multipart)
 *        over a RELEASED dataset this call itself opens the new draft version
 *        (verified in the Dataverse source — see depositToDataverse)
 *   POST /api/datasets/:persistentId/actions/:publish?type=major
 *        → 200 published, 202 accepted (review workflow configured)
 *   POST /api/datasets/:persistentId/submitForReview     → gated instances
 *   GET  /api/datasets/:persistentId/                   → read back id + URL
 *
 * Three properties are enforced here, not remembered:
 *
 *   1. ALL-OR-NOTHING (§8.4): the payload is rendered and validated against
 *      the vendored `scripts/schemas/dataverse-dataset-schema.json` BEFORE
 *      any network call, and every release asset is resolved before the
 *      dataset exists. A payload that fails validation — or a missing asset —
 *      deposits nothing.
 *   2. THE INSTANCE'S OWN SCHEMA (§6): the same payload is re-validated
 *      against the collection's live `datasetSchema` before the first
 *      state-changing call. A read that 404s (an instance that does not
 *      publish the endpoint) is reported and the vendored gate stands; a
 *      schema that rejects the payload stops the deposit.
 *   3. NO GUESSED LICENSE: the `license` object comes from the instance's own
 *      `GET /api/licenses`, matched by SPDX `rightsIdentifier` or by name.
 *      No match is a hard failure before `POST …/datasets` — Dataverse's
 *      default is CC0, and silently relicensing the work to CC0 is not a
 *      default this family accepts.
 */
import { randomBytes } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { basename } from 'path';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import type { ReleaseMetadata } from '../tasks/citation.js';
import type { PackageMetadata } from '../types.js';
import {
  DATAVERSE_TARGET_PREFIX,
  REGISTRY_PATH,
  appendEntry,
  findEntry,
  mirrorMarker,
  readRegistry,
  type DepositEntry,
  type DepositFileRecord,
  type DepositTarget
} from './registry.js';
import { DataverseHttpError, type HttpResponse, type HttpTransport } from './transport.js';

/** The vendored, byte-identical copy of the guide's published dataset schema. */
const PAYLOAD_SCHEMA = 'scripts/schemas/dataverse-dataset-schema.json';

/** Where the instance catalog lives (shared byte-identically across the family). */
export const TARGETS_PATH = 'scripts/deposit/targets.json';

/**
 * `POST /api/datasets/:persistentId/actions/:publish?type=major` — EVERY
 * publish, not only the first one: guides.dataverse.org §Dataset Versions —
 * *"If files were added or removed … you must agree to publish the draft as
 * a major version"* — and every release of this family uploads its assets.
 */
const PUBLISH_TYPE = 'major';

/* ------------------------------------------------------------------ catalog */

export interface DataverseTarget {
  /** Uppercase, no internal underscores: it is the secret-name fragment. */
  id: string;
  name: string;
  baseUrl: string;
}

/**
 * One ENABLED instance: the catalog row plus the repository's own deposit
 * configuration from package.json `metadata.deposits.dataverse[id]`
 * (SPEC-006 §10.6). `parent` deliberately does not live in targets.json —
 * the collection is a per-repository decision, not a property of the
 * instance's software.
 */
export interface DataverseInstance extends DataverseTarget {
  /** Alias of the Dataverse collection the dataset lives under. */
  parent: string;
  /** The dataset's persistentId (`doi:…`), once the first create assigned it. */
  pid?: string;
  /** Per-instance override of package.json `metadata.dataverseSubject`. */
  subject?: string;
}

interface DataverseTargetCatalog {
  description: string;
  targets: DataverseTarget[];
}

/** The `metadata.deposits` block of package.json, as far as this adapter reads it. */
interface PackageDeposits {
  metadata?: {
    dataverseSubject?: string;
    deposits?: {
      dataverse?: Record<string, { parent?: unknown; pid?: unknown; subject?: unknown }>;
    };
  };
}

/** `dataverse:HARVARD` — the registry's target key for one instance. */
export function dataverseTargetId(target: DataverseTarget): `dataverse:${string}` {
  return `${DATAVERSE_TARGET_PREFIX}${target.id}`;
}

/** The secret/env name of an instance's token: `DATAVERSE_HARVARD_TOKEN`. */
export function dataverseSecretName(id: string): string {
  return `DATAVERSE_${id}_TOKEN`;
}

/** Read the catalog; a malformed file fails loudly instead of depositing nowhere. */
export function loadDataverseTargets(path: string = TARGETS_PATH): DataverseTarget[] {
  if (!existsSync(path)) {
    throw new Error(`${path} is missing — the Dataverse instance catalog is the source of targets (SPEC-006 §6)`);
  }
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<DataverseTargetCatalog>;
  if (!Array.isArray(parsed.targets) || parsed.targets.length === 0) {
    throw new Error(`${path} has no "targets" array — add at least one instance`);
  }
  for (const target of parsed.targets) {
    if (!target.id || !target.baseUrl) {
      throw new Error(`${path} has a target without id/baseUrl — repair it by hand`);
    }
    if ('parent' in target) {
      throw new Error(
        `${path} target "${target.id}" still carries "parent" — the collection lives in package.json ` +
          'metadata.deposits.dataverse now (SPEC-006 §10.6); remove it here'
      );
    }
    if (!/^[A-Z][A-Z0-9]*$/.test(target.id)) {
      throw new Error(
        `${path} target id "${target.id}" must be UPPERCASE without internal underscores — ` +
          'it is interpolated into the secret name DATAVERSE_{ID}_TOKEN'
      );
    }
  }
  return parsed.targets;
}

/**
 * The instances this repository is ENABLED to deposit to: the keys of
 * package.json `metadata.deposits.dataverse`, joined with their catalog row
 * (`baseUrl`) from `targets.json`. An empty or absent block means zero
 * instances — a repository without a Dataverse deposit simply has nothing to
 * do here, which is a state, not an error.
 *
 * Fails loudly, offline, on anything inconsistent: an instance id the
 * catalog does not carry (no baseUrl to call), or a config without `parent`
 * (the collection is required by the schema — the same check, in code).
 */
export function loadEnabledInstances(
  pkgPath = 'package.json',
  targetsPath: string = TARGETS_PATH
): DataverseInstance[] {
  if (!existsSync(pkgPath)) {
    throw new Error(`${pkgPath} is missing — the enabled Dataverse instances are declared there`);
  }
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as PackageDeposits;
  const configured = pkg.metadata?.deposits?.dataverse;
  if (configured === undefined) return [];
  if (typeof configured !== 'object' || configured === null || Array.isArray(configured)) {
    throw new Error(`${pkgPath} metadata.deposits.dataverse must be an object keyed by instance id`);
  }

  const catalog = loadDataverseTargets(targetsPath);
  return Object.entries(configured).map(([id, config]) => {
    const target = catalog.find(candidate => candidate.id === id);
    if (!target) {
      throw new Error(
        `${pkgPath} enables Dataverse instance "${id}" which ${targetsPath} does not carry — ` +
          'add the instance to the catalog (id + baseUrl) first'
      );
    }
    if (typeof config?.parent !== 'string' || config.parent.trim() === '') {
      throw new Error(
        `${pkgPath} metadata.deposits.dataverse.${id}.parent is missing — the collection alias the ` +
          'dataset lives under is required (e.g. "root")'
      );
    }
    const instance: DataverseInstance = { ...target, parent: config.parent };
    if (typeof config.pid === 'string' && config.pid) instance.pid = config.pid;
    if (typeof config.subject === 'string' && config.subject) instance.subject = config.subject;
    return instance;
  });
}

/**
 * The dry-run plan for one instance — pure, no network (SPEC-006 §7: a dry
 * run validates and prints the plan, it never reads or writes state). The
 * version state of a configured pid is deliberately NOT probed here; the
 * real run reads it with one GET before choosing reuse vs. new draft.
 */
export function planForInstance(instance: DataverseInstance): string {
  return instance.pid
    ? `new version on ${instance.pid} (version state checked at run time)`
    : `create new dataset under ${instance.parent}`;
}

/* ------------------------------------------------------- pid auto-write */

/** The slice of package.json the pid auto-write touches (SPEC-006 §10.6 E). */
interface PidBearingPackage {
  metadata?: {
    deposits?: {
      dataverse?: Record<string, { parent: string; pid?: string }>;
    };
  };
}

/**
 * Write a freshly assigned persistentId into package.json — the auto-write of
 * SPEC-006 §10.6 (E). Surgical by construction: parse → set the one field →
 * re-serialize with `JSON.stringify(pkg, null, 2)` + newline. Every package.json
 * of the family round-trips byte-identically through exactly that call, so the
 * git diff of an auto-write is the pid line and nothing else, and the key
 * order of the file is preserved (parse and stringify both keep insertion
 * order).
 *
 * Only called when the pid has JUST been assigned by a create; it is
 * idempotent (an already-recorded pid rewrites nothing) and it refuses to
 * invent the instance block — a missing `metadata.deposits.dataverse[<ID>]`
 * is a hand-repair, never a write the adapter guesses at.
 */
export function writeAssignedPid(instanceId: string, pid: string, path = 'package.json'): void {
  const raw = readFileSync(path, 'utf8');
  const pkg = JSON.parse(raw) as PidBearingPackage;
  const dataverse = pkg.metadata?.deposits?.dataverse;
  const config = dataverse?.[instanceId];
  if (!dataverse || !config) {
    throw new Error(
      `${path} has no metadata.deposits.dataverse.${instanceId} — the assigned pid ${pid} cannot be ` +
        'recorded there; add the instance (with its parent) by hand before depositing'
    );
  }
  if (config.pid === pid) return;
  // A brand-new pid is written FIRST in the instance object: appending it
  // after `parent` would also add a comma to the parent line, so the git
  // diff would be two lines instead of the pid line alone. Replacing an
  // existing pid keeps its position and rewrites that one line.
  dataverse[instanceId] = config.pid === undefined ? { pid, ...config } : { ...config, pid };
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

/**
 * Report an assigned pid: locally it is written into package.json and the log
 * asks the operator to commit it; in CI (`CI` is set by GitHub Actions) there
 * is nobody to commit, so the pid is only LOGGED with the exact instruction —
 * never a failure (SPEC-006 §10.6: the deposit itself must not be lost
 * because a runner cannot write to the repository).
 *
 * Returns `true` when the file now carries the pid.
 */
export function recordAssignedPid(instanceId: string, pid: string, path = 'package.json'): boolean {
  if (process.env.CI) {
    console.log(
      `  ! pid assigned: ${pid} — add it to ${path} metadata.deposits.dataverse.${instanceId}.pid ` +
        'and commit it (CI never commits; the next release hard-fails without it)'
    );
    return false;
  }
  writeAssignedPid(instanceId, pid, path);
  console.log(`  ✓ pid assigned: ${pid} — commit package.json`);
  return true;
}

/**
 * The token of one instance from the environment.
 *
 * Local replay: `loadLocalEnv` has already folded the gitignored `.env` into
 * `process.env`, so `DATAVERSE_HARVARD_TOKEN` is simply read by name.
 * CI: the workflow writes `DATAVERSE_{ID}_TOKEN` into `$GITHUB_ENV` from
 * `secrets[format('DATAVERSE_{0}_TOKEN', id)]`, so the same lookup works in
 * both runners — one naming rule, no second code path.
 *
 * A missing or empty value is `undefined`: an instance without a token is
 * SKIPPED with a warning, never a failure (one target without a token must
 * not take down the deposit of the others).
 */
export function resolveDataverseToken(id: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env[dataverseSecretName(id)];
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : undefined;
}

/* ------------------------------------------------------------------ render */

/**
 * The citation block's `subject` (controlled vocabulary of the instance).
 *
 * Since SPEC-006 §10.6 the value is EXPLICIT: package.json
 * `metadata.dataverseSubject` (schema-required, its enum is the 14 values the
 * standard citation block ships with — verified live against
 * `GET /api/metadatablocks/citation` on Harvard Dataverse), with an optional
 * per-instance override in `metadata.deposits.dataverse.<ID>.subject`. The
 * override wins when present; with neither set the deposit hard-fails before
 * any network call instead of guessing a vocabulary the instance may reject.
 *
 * The `resourceType` → subject map (`DATAVERSE_SUBJECT`) is gone on purpose:
 * `resourceType` describes the work, `subject` describes where it is filed,
 * and the two are not derivable from one another — the same reason the
 * Zenodo and Figshare adapters keep their own vocabulary tables is now an
 * explicit field rather than a second table to keep in sync.
 */
export function resolveDataverseSubject(
  instance: { subject?: string },
  base: string | undefined
): string {
  // A blank override is not a value: it falls through to the base subject
  // instead of failing the deposit on an empty string.
  const subject = [instance.subject, base].find(
    value => typeof value === 'string' && value.trim() !== ''
  );
  if (!subject) {
    throw new Error(
      'no Dataverse subject — set metadata.dataverseSubject in package.json ' +
        '(or metadata.deposits.dataverse.<ID>.subject to override it for one instance); ' +
        'the value must be one of the 14 citation controlled vocabulary values (SPEC-006 §10.6)'
    );
  }
  return subject;
}

/**
 * ISO 639-2 (`package.json` `metadata.language`) → the citation block's
 * `language` controlled vocabulary, which spells languages out ("English").
 * An unmapped code omits the field rather than posting a value the instance's
 * vocabulary may reject.
 */
export const DATAVERSE_LANGUAGES: Record<string, string> = {
  eng: 'English'
};

export interface DataverseField {
  typeName: string;
  typeClass: 'primitive' | 'compound' | 'controlledVocabulary';
  multiple: boolean;
  value: unknown;
}

/** The rendered `POST …/datasets` body — validated before any network call. */
export interface DataverseDatasetPayload {
  datasetVersion: {
    license?: { name: string; uri: string };
    metadataBlocks: {
      citation: {
        displayName: string;
        fields: DataverseField[];
      };
    };
  };
}

function primitive(typeName: string, value: string): DataverseField {
  return { typeName, typeClass: 'primitive', multiple: false, value };
}

function compound(typeName: string, value: Record<string, DataverseField>[]): DataverseField {
  return { typeName, typeClass: 'compound', multiple: true, value };
}

/**
 * Render the IR into a Dataverse dataset body. Pure: no network, no fs.
 *
 * Only the citation block is populated — the block every installation ships
 * and the only one the guide's required-field list speaks of (Title, Author
 * Name, Point of Contact Email, Description Text, Subject). The dataset's
 * `datasetType` is left at the default `dataset`: a Dataverse record is a
 * dataset package, not a preprint (DEP-001's structural caveat), and the
 * mirror says so in `relatedMaterial` instead of asserting a type the
 * instance may not have.
 *
 * `subject` is the value `resolveDataverseSubject` produced (instance
 * override → `metadata.dataverseSubject` → hard-fail); it is passed resolved
 * so every caller renders the same payload for the same configuration.
 */
export function buildDatasetPayload(
  ir: ReleaseMetadata,
  instance: { subject?: string },
  contactEmail: string,
  dataverseSubject: string | undefined
): DataverseDatasetPayload {
  const subject = resolveDataverseSubject(instance, dataverseSubject);

  const email = contactEmail.trim();
  if (!email) {
    throw new Error(
      'package.json metadata.contactEmail is empty — Dataverse requires a point-of-contact email ' +
        'for every dataset, so no payload can be rendered (nothing was deposited)'
    );
  }

  const contact = ir.authors[0];
  const contactName = `${contact['family-names']}, ${contact['given-names']}`;

  const description = [
    ir.abstract,
    `${mirrorMarker(ir.version)} — mirrored from ${ir.repositoryCode}${ir.doi ? ` · concept DOI ${ir.doi}` : ''}`
  ].join('\n\n');

  const fields: DataverseField[] = [
    primitive('title', ir.title),
    compound(
      'author',
      ir.authors.map(author => {
        const person: Record<string, DataverseField> = {
          authorName: primitive('authorName', `${author['family-names']}, ${author['given-names']}`)
        };
        if (author.affiliation) person.authorAffiliation = primitive('authorAffiliation', author.affiliation);
        if (author.orcid) {
          person.authorIdentifierScheme = {
            typeName: 'authorIdentifierScheme',
            typeClass: 'controlledVocabulary',
            multiple: false,
            value: 'ORCID'
          };
          person.authorIdentifier = primitive(
            'authorIdentifier',
            author.orcid.replace(/^https?:\/\/(dx\.)?orcid\.org\//, '')
          );
        }
        return person;
      })
    ),
    compound('datasetContact', [
      {
        datasetContactName: primitive('datasetContactName', contactName),
        datasetContactEmail: primitive('datasetContactEmail', email),
        ...(contact.affiliation ? { datasetContactAffiliation: primitive('datasetContactAffiliation', contact.affiliation) } : {})
      }
    ]),
    compound('dsDescription', [{ dsDescriptionValue: primitive('dsDescriptionValue', description) }]),
    {
      typeName: 'subject',
      typeClass: 'controlledVocabulary',
      multiple: true,
      value: [subject]
    },
    compound(
      'keyword',
      ir.keywords.map(keyword => ({ keywordValue: primitive('keywordValue', keyword) }))
    )
  ];

  const language = ir.language ? DATAVERSE_LANGUAGES[ir.language] : undefined;
  if (language) {
    fields.push({ typeName: 'language', typeClass: 'controlledVocabulary', multiple: true, value: [language] });
  }

  if (ir.doi) {
    fields.push({
      typeName: 'relatedMaterial',
      typeClass: 'primitive',
      multiple: true,
      value: [`Zenodo record of the same work — concept DOI ${ir.doi}`]
    });
  }

  return {
    datasetVersion: {
      metadataBlocks: {
        citation: { displayName: 'Citation Metadata', fields }
      }
    }
  };
}

let payloadValidator: ValidateFunction | undefined;
let payloadAjv: Ajv | undefined;

function newAjv(): Ajv {
  const ajv = new Ajv({ allErrors: true, strict: false });
  (addFormats as unknown as (instance: Ajv) => void)(ajv);
  return ajv;
}

/**
 * The §8.4 gate: a payload that fails here never reaches the network.
 *
 * The vendored file declares draft-04 (the dialect Dataverse publishes) but
 * constrains the citation block with `contains`/`const`, which draft-04 does
 * not define — so the declared `$schema` is dropped and the schema is
 * compiled with the family's own `ajv`, exactly as every other schema in
 * `scripts/schemas/` is. Nothing else in the file is dialect-specific.
 * Throws with the ajv text so the failure names the field.
 */
export function validateDatasetPayload(payload: unknown): DataverseDatasetPayload {
  if (!payloadValidator) {
    payloadAjv = newAjv();
    const schema = JSON.parse(readFileSync(PAYLOAD_SCHEMA, 'utf8')) as Record<string, unknown>;
    delete schema.$schema;
    payloadValidator = payloadAjv.compile(schema);
  }
  if (!payloadValidator(payload)) {
    throw new Error(
      `dataverse payload failed ${PAYLOAD_SCHEMA} validation — nothing was deposited:\n    ` +
        (payloadAjv?.errorsText(payloadValidator.errors, { separator: '\n    ' }) ?? 'unknown error')
    );
  }
  return payload as DataverseDatasetPayload;
}

/**
 * The §6 gate: the SAME payload against the instance's own JSON Schema, read
 * from the collection's `datasetSchema` endpoint before anything is created.
 * The instance declares whatever dialect it likes — the `$schema` is dropped
 * before compiling, for the same reason as above.
 *
 * `404` means the instance does not publish the endpoint — reported, and the
 * vendored offline gate stays in force. A schema that cannot be compiled is
 * reported the same way; a schema that COMPILES and REJECTS the payload stops
 * the deposit, because that is the instance telling us what it requires.
 */
function validateAgainstInstanceSchema(schema: object, payload: unknown, label: string): void {
  const candidate = { ...(schema as Record<string, unknown>) };
  // The dialect is the instance's choice; the keyword set we compile with is
  // draft-04, so the declared `$schema` is dropped rather than resolved.
  delete candidate.$schema;
  const ajv = newAjv();
  let validate: ValidateFunction;
  try {
    validate = ajv.compile(candidate);
  } catch (error) {
    console.warn(
      `  ! ${label} could not be compiled by the adapter — the vendored offline gate still applied ` +
        `(${error instanceof Error ? error.message : String(error)})`
    );
    return;
  }
  if (!validate(payload)) {
    throw new Error(
      `${label} rejected the payload — nothing was deposited:\n    ` +
        ajv.errorsText(validate.errors, { separator: '\n    ' })
    );
  }
  console.log(`  ✓ payload validated against ${label}.`);
}

/* ------------------------------------------------------------------ files */

/** A local release asset (`.release-it.ts` `github.assets`), read once. */
export interface DataverseUploadFile {
  name: string;
  size: number;
  bytes: Buffer;
}

/** Read one release asset, failing before anything exists on the instance. */
export function readReleaseAsset(path: string): DataverseUploadFile {
  if (!existsSync(path)) {
    throw new Error(
      `release asset missing: ${path} — a deposit uploads the whole release asset set or nothing`
    );
  }
  const bytes = readFileSync(path);
  return { name: basename(path), size: bytes.byteLength, bytes };
}

/** The documented multipart body: one `file` part, `multipart/form-data`. */
function multipartBody(file: DataverseUploadFile, boundary: string): Buffer {
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${file.name}"\r\n` +
      'Content-Type: application/octet-stream\r\n\r\n',
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([head, file.bytes, tail]);
}

/* ----------------------------------------------------------------- license */

export interface DataverseLicense {
  id: number;
  name: string;
  uri: string;
  active?: boolean;
  rightsIdentifier?: string;
}

function licenseTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * Resolve `package.json` `license` (SPDX) to the instance's own license entry.
 *
 * Two exact matches and nothing else: the SPDX `rightsIdentifier` the instance
 * publishes (CC0 carries it), or a token-for-token equality between the SPDX
 * id and the license name (`CC-BY-4.0` ↔ `CC BY 4.0`). Inactive licenses are
 * never eligible; two matches count as no match. Returns `undefined` rather
 * than guessing — the caller treats that as a hard stop before creation.
 */
export function resolveLicense(
  license: string,
  licenses: DataverseLicense[]
): { name: string; uri: string } | undefined {
  const spdx = licenseTokens(license);
  if (spdx.length === 0) return undefined;

  const eligible = licenses.filter(candidate => candidate.active !== false);
  const matches = eligible.filter(candidate => {
    if (candidate.rightsIdentifier && candidate.rightsIdentifier === license.trim()) return true;
    const name = licenseTokens(candidate.name);
    return name.length === spdx.length && name.every((token, index) => token === spdx[index]);
  });

  const ids = [...new Set(matches.map(match => match.id))];
  if (ids.length !== 1) return undefined;
  const winner = matches[0];
  return winner.uri ? { name: winner.name, uri: winner.uri } : undefined;
}

/* ----------------------------------------------------------------- client */

interface DatasetSummary {
  type?: string;
  name?: string;
  global_id?: string;
  description?: string;
}

interface DatasetDetail {
  id?: number;
  persistentId?: string;
  persistentUrl?: string;
  latestVersion?: { versionState?: string; versionNumber?: number; versionMinorNumber?: number };
}

/** Unwrap Dataverse's `{ status, data }` envelope, failing on a non-OK status. */
function unwrap<T>(parsed: unknown, operation: string): T {
  if (parsed && typeof parsed === 'object' && 'status' in parsed) {
    const envelope = parsed as { status?: string; data?: unknown; message?: string };
    if (envelope.status !== 'OK') {
      throw new Error(
        `${operation} returned status "${String(envelope.status)}"${envelope.message ? `: ${envelope.message}` : ''}`
      );
    }
    return envelope.data as T;
  }
  return parsed as T;
}

class DataverseClient {
  private readonly base: string;

  constructor(
    private readonly instance: DataverseInstance,
    private readonly token: string,
    private readonly transport: HttpTransport
  ) {
    this.base = instance.baseUrl.replace(/\/$/, '');
  }

  private auth(): Record<string, string> {
    return { 'X-Dataverse-key': this.token, 'Content-Type': 'application/json' };
  }

  private async send(
    operation: string,
    method: string,
    url: string,
    body?: unknown,
    headers?: Record<string, string>
  ): Promise<HttpResponse> {
    // Plain objects are the JSON body; a string/bytes body (multipart) goes
    // through untouched, because it is already the encoded payload.
    const encoded =
      body === undefined
        ? undefined
        : typeof body === 'string' || body instanceof Uint8Array
          ? body
          : JSON.stringify(body);
    const response = await this.transport.request({
      method,
      url,
      headers: headers ?? this.auth(),
      body: encoded
    });
    if (!response.ok) {
      throw new DataverseHttpError(operation, response.status, response.body);
    }
    return response;
  }

  private static json<T>(response: HttpResponse, operation: string): T {
    if (!response.body) return {} as T;
    try {
      return unwrap<T>(JSON.parse(response.body), operation);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith(`${operation} returned status`)) throw error;
      throw new Error(`${operation} returned a body that is not JSON: ${response.body.slice(0, 200)}`);
    }
  }

  /** The instance's own JSON Schema for the parent collection (§6 dynamic endpoint). */
  async readInstanceSchema(): Promise<object | undefined> {
    const url = `${this.base}/api/dataverses/${this.instance.parent}/datasetSchema`;
    const response = await this.transport.request({ method: 'GET', url, headers: this.auth() });
    // 404 — the instance does not publish the endpoint; 401/403 — it exists
    // but this token may not read it (DataverseNL gates datasetSchema behind
    // collection permissions). All three fall back to the vendored schema:
    // the offline gate stays in force either way.
    if (response.status === 404 || response.status === 401 || response.status === 403) return undefined;
    if (!response.ok) throw new DataverseHttpError('read datasetSchema', response.status, response.body);
    if (!response.body) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.body);
    } catch {
      throw new Error(`read datasetSchema returned a body that is not JSON: ${response.body.slice(0, 200)}`);
    }
    // Dataverse wraps API answers in { status, data }; a bare schema body is
    // tolerated too, because the endpoint's envelope is not documented.
    const schema = parsed && typeof parsed === 'object' && 'status' in parsed
      ? unwrap<object | undefined>(parsed, 'read datasetSchema')
      : parsed;
    return schema && typeof schema === 'object' ? schema : undefined;
  }

  async listLicenses(): Promise<DataverseLicense[]> {
    const response = await this.send('list licenses', 'GET', `${this.base}/api/licenses`);
    return DataverseClient.json<DataverseLicense[]>(response, 'list licenses');
  }

  /**
   * Idempotency guard: find the dataset this exact version already created.
   *
   * Two queries, because the guide documents `fq=publicationStatus:Published`
   * as a RESTRICTION ("retrieves only RELEASED versions"), so the unfiltered
   * query may or may not carry drafts depending on the installation: the
   * default query first, then an explicit `Draft` pass. Precision comes from
   * the client-side filter — exact title AND the provenance marker in the
   * description — never from Solr's ranking.
   */
  async findExistingMirror(title: string, marker: string): Promise<DatasetDetail | undefined> {
    const statuses: Array<string | undefined> = [undefined, 'Draft'];
    for (const status of statuses) {
      const query = `${this.base}/api/search?q=${encodeURIComponent(marker)}&type=dataset&per_page=100${
        status ? `&fq=publicationStatus:${status}` : ''
      }`;
      const response = await this.transport.request({ method: 'GET', url: query, headers: this.auth() });
      if (response.status === 404 || response.status === 401 || response.status === 403) {
        // The instance has no usable /api/search (Recherche Data Gouv answers
        // 404 behind its proxy): the idempotency probe cannot run here, so the
        // deposit proceeds and the marker in the description stays the record.
        console.warn(
          `  ! ${this.instance.id}: /api/search unavailable (HTTP ${response.status}) — idempotency probe skipped`
        );
        return undefined;
      }
      if (!response.ok) throw new DataverseHttpError('search datasets', response.status, response.body);
      const data = DataverseClient.json<{ items?: DatasetSummary[] }>(response, 'search datasets');
      const hit = (data.items ?? []).find(
        item => item.type === 'dataset' && item.name === title && String(item.description ?? '').includes(marker)
      );
      if (hit?.global_id) {
        const detail = await this.getDataset(hit.global_id);
        if (detail) return detail;
      }
    }
    return undefined;
  }

  async getDataset(persistentId: string): Promise<DatasetDetail | undefined> {
    const url = `${this.base}/api/datasets/:persistentId/?persistentId=${encodeURIComponent(persistentId)}`;
    const response = await this.send('read dataset', 'GET', url);
    const data = DataverseClient.json<DatasetDetail>(response, 'read dataset');
    return data && typeof data === 'object' ? data : undefined;
  }

  /**
   * Read the version state of a CONFIGURED pid (§10.6 step 2). `undefined`
   * means the instance does not know the pid: HTTP 404, or the
   * `{ status: 'ERROR' }` envelope some builds answer with HTTP 200 for an
   * unknown persistentId. Every other failure is thrown — "the instance is
   * broken" must never be reported as "the pid does not exist".
   */
  async findDatasetByPid(persistentId: string): Promise<DatasetDetail | undefined> {
    const url = `${this.base}/api/datasets/:persistentId/?persistentId=${encodeURIComponent(persistentId)}`;
    const response = await this.transport.request({ method: 'GET', url, headers: this.auth() });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new DataverseHttpError('read dataset', response.status, response.body);
    if (!response.body) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.body);
    } catch {
      throw new Error(`read dataset returned a body that is not JSON: ${response.body.slice(0, 200)}`);
    }
    if (parsed && typeof parsed === 'object' && 'status' in parsed) {
      const envelope = parsed as { status?: string; data?: DatasetDetail; message?: string };
      if (envelope.status === 'ERROR') return undefined;
      if (envelope.status !== 'OK') {
        throw new Error(
          `read dataset returned status "${String(envelope.status)}"${envelope.message ? `: ${envelope.message}` : ''}`
        );
      }
      return envelope.data;
    }
    return parsed as DatasetDetail;
  }

  async createDataset(payload: DataverseDatasetPayload): Promise<{ id: number; persistentId: string }> {
    const response = await this.send(
      'create dataset',
      'POST',
      `${this.base}/api/dataverses/${this.instance.parent}/datasets`,
      payload
    );
    const created = DataverseClient.json<{ id?: number; persistentId?: string }>(response, 'create dataset');
    if (typeof created.id !== 'number' || !created.persistentId) {
      throw new Error(`create dataset returned no id/persistentId: ${response.body.slice(0, 200)}`);
    }
    return { id: created.id, persistentId: created.persistentId };
  }

  async addFile(persistentId: string, file: DataverseUploadFile): Promise<number> {
    const boundary = `------------------------${randomBytes(12).toString('hex')}`;
    const url = `${this.base}/api/datasets/:persistentId/add?persistentId=${encodeURIComponent(persistentId)}`;
    const uploaded = await this.send(
      `upload ${file.name}`,
      'POST',
      url,
      multipartBody(file, boundary),
      {
        'X-Dataverse-key': this.token,
        'Content-Type': `multipart/form-data; boundary=${boundary}`
      }
    );
    // Dataverse answers `{files: [{dataFile: {id}}]}` on current builds (the
    // first live upload proved it); older ones answered a bare file object or
    // an array of them. Accept every documented shape — the file id is what
    // the manifest records.
    const payload = DataverseClient.json<
      { id?: number; files?: Array<{ id?: number; dataFile?: { id?: number } }> } | Array<{ id?: number }>
    >(uploaded, `upload ${file.name}`);
    const candidates = Array.isArray(payload)
      ? payload
      : payload.files
        ? payload.files.map(entry => entry.dataFile ?? entry)
        : [payload];
    const fileId = candidates[0]?.id;
    if (typeof fileId !== 'number') {
      throw new Error(`upload ${file.name} returned no file id: ${uploaded.body.slice(0, 200)}`);
    }
    return fileId;
  }

  /**
   * Publish. `200` is the documented success; `202` is documented as normal
   * for "installations that have workflows configured" — i.e. the instance
   * runs a review workflow and the dataset is NOT public yet. That is a
   * reportable state, not an error (SPEC-006 §6 Phase 3).
   */
  async publish(persistentId: string): Promise<'published' | 'pending-review'> {
    const url =
      `${this.base}/api/datasets/:persistentId/actions/:publish` +
      `?persistentId=${encodeURIComponent(persistentId)}&type=${PUBLISH_TYPE}`;
    const response = await this.send('publish dataset', 'POST', url);
    return response.status === 202 ? 'pending-review' : 'published';
  }

  /** The documented equivalent of the UI's "Submit for Review" button. */
  async submitForReview(persistentId: string): Promise<boolean> {
    try {
      await this.send(
        'submit dataset for review',
        'POST',
        `${this.base}/api/datasets/:persistentId/submitForReview?persistentId=${encodeURIComponent(persistentId)}`
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Best-effort removal of a draft we created but could not finish, so an
   * interrupted run leaves no orphan behind (the same housekeeping §11.9 R4
   * asks of the Zenodo draft). Never replaces the original error.
   */
  async discardDraft(datasetId: number, cause: unknown): Promise<void> {
    try {
      await this.send(`discard draft ${datasetId}`, 'DELETE', `${this.base}/api/datasets/${datasetId}/versions/:draft`);
      console.warn(`  ! discarded unpublished Dataverse draft ${datasetId} after: ${String(cause)}`);
    } catch (cleanupError) {
      console.warn(
        `  ! Dataverse draft ${datasetId} may still exist — publish or delete it manually ` +
          `(cleanup failed: ${String(cleanupError)})`
      );
    }
  }
}

/* ------------------------------------------------------------- orchestrator */

export interface DepositToDataverseRequest {
  ir: ReleaseMetadata;
  /** The enabled instance: catalog row (`baseUrl`) + package.json deposit config. */
  instance: DataverseInstance;
  /** package.json `metadata.dataverseSubject` — the base the instance may override. */
  dataverseSubject?: string;
  token: string;
  transport: HttpTransport;
  /** Release assets to upload (`.release-it.ts` `github.assets`). */
  files: string[];
  /** Point of contact for the dataset — package.json `metadata.contactEmail`. */
  contactEmail: string;
  /**
   * Where the pid auto-write lands (default `package.json`). Tests point it
   * at a temp copy so an exercised create can never touch the real file.
   */
  packagePath?: string;
}

export interface DataverseDepositOutcome {
  entry: DepositEntry;
  /** `true` when this version already exists on the instance — nothing created. */
  skipped: boolean;
  /** `undefined` when the existing dataset's version state is neither RELEASED nor IN_REVIEW. */
  status: 'published' | 'pending-review' | undefined;
}

/**
 * Deposit one release to one Dataverse instance — the versioned flow of
 * SPEC-006 §10.6: ONE dataset per repository per instance, versioned release
 * after release (one DOI, major versions; guides.dataverse.org §Dataset
 * Versions: *"If files were added or removed … you must agree to publish the
 * draft as a major version"*).
 *
 * Order of operations is the §8.4 contract: render → validate → resolve the
 * release assets (all offline), THEN the instance's own schema, the guard and
 * the license lookup (all read-only), and only then the first state-changing
 * call. Every failure before a create leaves the instance untouched; a failure
 * after OUR create discards that draft only when its pid was not recorded —
 * a draft whose pid sits in package.json is kept, because the pid is the
 * record and re-running reuses the draft.
 *
 * Version state (step 2 of §10.6), read with one GET before uploading:
 *
 *   no pid        → `POST /api/dataverses/{parent}/datasets` (create), the
 *                   persistentId is auto-written into package.json and the
 *                   log asks the operator to commit it;
 *   DRAFT         → reuse that draft: upload + publish;
 *   RELEASED      → upload + publish: the upload itself opens the next draft
 *                   version (verified in the Dataverse source — see below);
 *   IN_REVIEW     → the draft under review is reused, with a warning;
 *   not found     → hard-fail naming the field to repair;
 *   anything else → hard-fail rather than guessing what the instance means.
 */
export async function depositToDataverse(request: DepositToDataverseRequest): Promise<DataverseDepositOutcome> {
  const { ir, instance, contactEmail } = request;
  const packagePath = request.packagePath ?? 'package.json';

  // Offline gate 1 — the payload (§8.4).
  const payload = validateDatasetPayload(
    buildDatasetPayload(ir, instance, contactEmail, request.dataverseSubject)
  );

  // Offline gate 2 — the whole release asset set, before anything exists.
  const files = request.files.map(readReleaseAsset);

  const client = new DataverseClient(instance, request.token, request.transport);
  const marker = mirrorMarker(ir.version);

  // Gate 3 — the instance's own JSON Schema (§6's dynamic endpoint), read-only.
  const instanceSchema = await client.readInstanceSchema();
  if (instanceSchema) {
    validateAgainstInstanceSchema(instanceSchema, payload, `${instance.id} datasetSchema`);
  } else {
    console.warn(
      `  ! ${instance.id} does not publish /api/dataverses/${instance.parent}/datasetSchema (404/401) — ` +
        `validated against ${PAYLOAD_SCHEMA} only`
    );
  }

  // Idempotency guard — second layer since §10.6: the pid flow already makes
  // a duplicate impossible, but the marker still catches a mirror created
  // outside this module before anything is uploaded.
  const existing = await client.findExistingMirror(ir.title, marker);
  if (existing) {
    if (typeof existing.id !== 'number') {
      throw new Error(
        `the mirror of ${ir.version} exists (${existing.persistentId ?? 'no persistent id'}) but the instance ` +
          'returned no dataset id — nothing was recorded'
      );
    }
    const existingStatus = statusOf(existing);
    const existingDoi = doiless(existing.persistentId);
    return {
      skipped: true,
      status: existingStatus,
      entry: {
        target: dataverseTargetId(instance),
        version: ir.version,
        depositId: existing.id,
        ...(existing.persistentId ? { pid: existing.persistentId } : {}),
        ...(existingDoi ? { doi: existingDoi } : {}),
        ...(existing.persistentUrl ? { url: existing.persistentUrl } : {}),
        timestamp: new Date().toISOString(),
        ...(existingStatus ? { status: existingStatus } : {})
      }
    };
  }

  // The license comes from the instance's own list — never from a guess.
  const license = resolveLicense(normalizeLicense(ir.license), await client.listLicenses());
  if (!license) {
    throw new Error(
      `no Dataverse license on ${instance.id} matches "${normalizeLicense(ir.license)}" — ` +
        'nothing was deposited (Dataverse would otherwise default to CC0; licenses are never guessed)'
    );
  }
  const finalPayload = validateDatasetPayload({ ...payload, datasetVersion: { ...payload.datasetVersion, license } });

  let persistentId: string;
  let datasetId: number | undefined;
  let createdThisRun = false;
  let pidRecorded = false;
  try {
    if (!instance.pid) {
      // §10.6 step 1 — the first release for this instance: create the
      // dataset and record the pid it was given, so every later release
      // versions THIS dataset instead of creating a second one.
      const created = await client.createDataset(finalPayload);
      datasetId = created.id;
      persistentId = created.persistentId;
      createdThisRun = true;
      console.log(`  ✓ Dataverse dataset ${created.id} created (${persistentId}).`);
      pidRecorded = recordAssignedPid(instance.id, persistentId, packagePath);
    } else {
      // §10.6 step 2 — the pid is configured: read its version state first.
      persistentId = instance.pid;
      const detail = await client.findDatasetByPid(persistentId);
      if (!detail) {
        throw new Error(
          `pid ${persistentId} not found on ${instance.id} — ` +
            `fix metadata.deposits.dataverse.${instance.id}.pid`
        );
      }
      if (typeof detail.id !== 'number') {
        throw new Error(
          `pid ${persistentId} on ${instance.id} returned no dataset id — nothing was recorded; ` +
            `inspect the dataset and fix metadata.deposits.dataverse.${instance.id}.pid`
        );
      }
      datasetId = detail.id;
      const state = detail.latestVersion?.versionState;
      if (state === 'DRAFT') {
        console.log(`  ✓ ${persistentId} on ${instance.id} has a DRAFT — reusing it (upload + publish).`);
      } else if (state === 'RELEASED') {
        // VERIFIED IN SOURCE (IQSS/dataverse, branch `develop`): there is no
        // `POST /api/datasets/:persistentId/versions`. In
        // src/main/java/edu/harvard/iq/dataverse/api/Datasets.java the path
        // `{id}/versions` exists only as GET `listVersions` (line 508) and as
        // PUT `{id}/versions/:draft` — `updateDraftVersion` (line 895), which
        // opens a draft over a RELEASED dataset through
        // `ds.getOrCreateEditVersion()` (line 927). The upload endpoint does
        // the same by itself: `POST {id}/add` (Datasets.java line 3231,
        // `addFileToDataset`) → `AddReplaceFileHelper.runAddFileByDataset` →
        // `step_030_createNewFilesViaIngest` → `dataset.getOrCreateEditVersion()`
        // (datasetutility/AddReplaceFileHelper.java line 1192) →
        // `Dataset.getOrCreateEditVersion()` (Dataset.java lines 410–427:
        // *"if the latest version is released or archived, create a new
        // version for editing"*). So the documented `add` call below opens
        // the next draft version on its own — the flow needs no separate
        // version-create call.
        console.log(
          `  ✓ ${persistentId} on ${instance.id} is RELEASED — the upload opens the next draft version.`
        );
      } else if (state === 'IN_REVIEW') {
        console.warn(
          `  ! ${persistentId} on ${instance.id} is IN_REVIEW — depositing into the draft under review.`
        );
      } else {
        throw new Error(
          `pid ${persistentId} on ${instance.id} returned no usable version state (${String(state)}) — ` +
            `inspect the dataset and fix metadata.deposits.dataverse.${instance.id}.pid`
        );
      }
    }

    if (typeof datasetId !== 'number') {
      // Unreachable by construction: both branches above assign it. Kept as a
      // hard stop so a future edit cannot record an entry without an id.
      throw new Error(`no dataset id for ${instance.id} — nothing was recorded`);
    }

    const uploaded: DepositFileRecord[] = [];
    for (const file of files) {
      const fileId = await client.addFile(persistentId, file);
      uploaded.push({ name: file.name, id: fileId });
      console.log(`  ✓ uploaded ${file.name} (${file.size} bytes, file id ${fileId}).`);
    }

    let status: 'published' | 'pending-review';
    try {
      status = await client.publish(persistentId);
    } catch (error) {
      // A gated instance refuses `publish` to authors; the documented
      // equivalent of the UI's "Submit for Review" is not a failure.
      const refused = error instanceof DataverseHttpError && error.status === 403;
      if (!(refused && (await client.submitForReview(persistentId)))) throw error;
      status = 'pending-review';
      console.warn(
        `  ! ${instance.id} does not let this account publish — submitted for review instead (${String(error)})`
      );
    }

    if (status === 'published') {
      console.log(`  ✓ Dataverse dataset ${datasetId} published (version ${PUBLISH_TYPE}).`);
    } else {
      console.warn(
        `  ! Dataverse dataset ${datasetId} accepted the publish but is PENDING REVIEW — ` +
          'the instance runs a workflow; recorded as pending-review in deposits.json.'
      );
    }

    const detail = await client.getDataset(persistentId);
    const doi = doiless(detail?.persistentId ?? persistentId);
    const latest = detail?.latestVersion;
    const datasetVersion =
      typeof latest?.versionNumber === 'number' && typeof latest.versionMinorNumber === 'number'
        ? `${latest.versionNumber}.${latest.versionMinorNumber}`
        : undefined;
    return {
      skipped: false,
      status,
      entry: {
        target: dataverseTargetId(instance),
        version: ir.version,
        depositId: datasetId,
        pid: persistentId,
        ...(datasetVersion ? { datasetVersion } : {}),
        ...(doi ? { doi } : {}),
        ...(detail?.persistentUrl ? { url: detail.persistentUrl } : {}),
        timestamp: new Date().toISOString(),
        files: uploaded,
        status
      }
    };
  } catch (error) {
    if (createdThisRun && datasetId !== undefined) {
      if (pidRecorded) {
        // The pid is in package.json now: an orphan draft is recoverable
        // (the next run reuses it), a deleted dataset would leave a pid that
        // points at nothing — so the draft is KEPT and said so.
        console.warn(
          `  ! draft dataset ${datasetId} kept — its pid is recorded in ${packagePath}; ` +
            're-running reuses it instead of creating a second dataset'
        );
      } else {
        await client.discardDraft(datasetId, error);
      }
    }
    throw error;
  }
}

/** `doi:10.5072/FK2/ABC` → `10.5072/FK2/ABC` (the family stores bare DOIs). */
function doiless(persistentId: string | undefined): string | undefined {
  if (!persistentId) return undefined;
  return persistentId.startsWith('doi:') ? persistentId.slice('doi:'.length) : persistentId;
}

/** RELEASED → published, IN_REVIEW → pending-review, anything else is unknown. */
function statusOf(detail: DatasetDetail): 'published' | 'pending-review' | undefined {
  const state = detail.latestVersion?.versionState;
  if (state === 'RELEASED') return 'published';
  if (state === 'IN_REVIEW') return 'pending-review';
  return undefined;
}

/** `license` is a plain SPDX id in every family repository today; arrays are tolerated. */
function normalizeLicense(license: ReleaseMetadata['license']): string {
  return Array.isArray(license) ? String(license[0] ?? '') : String(license ?? '');
}

/* ------------------------------------------------------------ multi-instance */

export interface RunDataverseDepositsRequest {
  ir: ReleaseMetadata;
  /** The ENABLED instances (package.json `metadata.deposits.dataverse`). */
  instances: DataverseInstance[];
  /** package.json `metadata.dataverseSubject` — the base subject of every instance. */
  dataverseSubject?: string;
  /** Defaults to `process.env`; the tests inject a two-target fixture. */
  env?: NodeJS.ProcessEnv;
  transport: HttpTransport;
  files: string[];
  /** Point of contact for every dataset — package.json `metadata.contactEmail`. */
  contactEmail: string;
  registryPath?: string;
  /** Where the pid auto-write lands (default `package.json`). */
  packagePath?: string;
}

export interface DataverseSkip {
  target: DepositTarget;
  reason: string;
}

export interface DataverseFailure {
  target: DepositTarget;
  error: Error;
}

export interface RunDataverseDepositsResult {
  entries: DepositEntry[];
  skipped: DataverseSkip[];
  failures: DataverseFailure[];
}

/**
 * The multi-instance loop behind `pnpm run deposit -- --target dataverse`.
 *
 * Per instance, in order: already recorded in `deposits.json` → skip; no token
 * → skip with a warning (never a failure — one instance without a token must
 * not stop the others); a prior deposit of this instance but NO pid in
 * package.json → hard failure naming the field to repair (SPEC-006 §10.6:
 * once a dataset exists, later releases version it — creating a second one
 * would break one-DOI-per-dataset); otherwise deposit and append the entry. An
 * instance that FAILS is reported and the loop continues, so one broken
 * instance cannot take down the deposit of the rest; the caller decides what
 * to do with `failures` (the CLI turns a non-empty list into a non-zero exit).
 */
export async function runDataverseDeposits(request: RunDataverseDepositsRequest): Promise<RunDataverseDepositsResult> {
  const env = request.env ?? process.env;
  const registryPath = request.registryPath ?? REGISTRY_PATH;
  const entries: DepositEntry[] = [];
  const skipped: DataverseSkip[] = [];
  const failures: DataverseFailure[] = [];

  for (const instance of request.instances) {
    const id = dataverseTargetId(instance);
    try {
      const registry = readRegistry(registryPath);
      const recorded = findEntry(registry, id, request.ir.version);
      if (recorded) {
        console.log(`  = ${id} already recorded for ${request.ir.version} — nothing to do.`);
        skipped.push({ target: id, reason: 'already recorded' });
        continue;
      }

      const token = resolveDataverseToken(instance.id, env);
      if (!token) {
        console.warn(
          `  ! ${id} skipped — ${dataverseSecretName(instance.id)} is not set (GitHub Secrets or the ` +
            'gitignored .env); the remaining targets still deposit.'
        );
        skipped.push({ target: id, reason: 'no token' });
        continue;
      }

      // SPEC-006 §10.6, decision 1: this repository has deposited to this
      // instance before (the registry remembers it), so a missing pid is a
      // configuration error — not an invitation to create a SECOND dataset.
      if (!instance.pid && registry.entries.some(entry => entry.target === id)) {
        throw new Error(
          `${id} already has a deposit in ${registryPath} but package.json carries no pid — ` +
            `restore metadata.deposits.dataverse.${instance.id}.pid (SPEC-006 §10.6: a later release ` +
            'versions the existing dataset instead of creating a second one)'
        );
      }

      const outcome = await depositToDataverse({
        ir: request.ir,
        instance,
        dataverseSubject: request.dataverseSubject,
        token,
        transport: request.transport,
        files: request.files,
        contactEmail: request.contactEmail,
        ...(request.packagePath ? { packagePath: request.packagePath } : {})
      });
      appendEntry(outcome.entry, registryPath);
      entries.push(outcome.entry);
      const suffix = outcome.entry.doi ? `, doi ${outcome.entry.doi}` : '';
      if (outcome.skipped) {
        console.log(`  = mirror already existed for ${request.ir.version} on ${id} (${outcome.entry.depositId}${suffix}).`);
      } else {
        console.log(
          `  ✓ deposited ${request.ir.version} to ${id} as dataset ${outcome.entry.depositId}${suffix}` +
            `${outcome.status === 'pending-review' ? ' (pending review)' : ''}; recorded in ${registryPath}.`
        );
      }
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      console.error(`[deposit] ${id}: ${failure.message}`);
      failures.push({ target: id, error: failure });
    }
  }

  return { entries, skipped, failures };
}
