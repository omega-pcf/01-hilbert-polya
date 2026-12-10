/**
 * Deposit module tests — SPEC-006 §7 (identical entry point), §8.4
 * (schema-validated before any network call; a payload that fails validation
 * deposits nothing) and §6 Phase 3 (the Dataverse adapter, multi-instance).
 *
 * NO NETWORK: every Figshare and Dataverse call goes through the injected
 * `HttpTransport`, so these tests drive the whole flow — instance schema,
 * guard, license lookup, create, multipart upload, publish, read-back,
 * review-gated publish, and the two-instance skip — against a scripted fake.
 * That is what makes them safe inside `pnpm run validate` (and inside the CI
 * job, which runs them before depositing).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { assembleReleaseMetadata, type ReleaseMetadata } from '../tasks/citation.js';
import {
  FIGSHARE_API_BASE,
  buildArticlePayload,
  depositToFigshare,
  mirrorMarker,
  resolveLicenseId,
  validateArticlePayload
} from '../deposit/figshare.js';
import {
  buildDatasetPayload,
  dataverseSecretName,
  depositToDataverse,
  loadDataverseTargets,
  resolveDataverseToken,
  resolveLicense,
  runDataverseDeposits,
  validateDatasetPayload,
  type DataverseDatasetPayload,
  type DataverseField,
  type DataverseTarget
} from '../deposit/dataverse.js';
import { appendEntry, findEntry, readRegistry, REGISTRY_PATH } from '../deposit/registry.js';
import type { HttpRequest, HttpResponse, HttpTransport } from '../deposit/transport.js';

const API = FIGSHARE_API_BASE;
const TOKEN = 'super-secret-figshare-token';

function jsonResponse(status: number, body: unknown): HttpResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {},
    body: typeof body === 'string' ? body : JSON.stringify(body)
  };
}

/** Records every request and answers from a route table, so call order is assertable. */
class FakeTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];

  constructor(
    private readonly routes: (request: HttpRequest) => HttpResponse | undefined = () => undefined
  ) {}

  async request(request: HttpRequest): Promise<HttpResponse> {
    this.calls.push(request);
    const response = this.routes(request);
    if (!response) {
      throw new Error(`unexpected ${request.method} ${request.url} — no fake route`);
    }
    return response;
  }

  callsTo(method: string, url: string): HttpRequest[] {
    return this.calls.filter(call => call.method === method && call.url === url);
  }
}

function repositoryIr(): ReleaseMetadata {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  return assembleReleaseMetadata(pkg.version);
}

/** A release asset in a temp directory — the deposit never writes to the repo. */
function withTempFile(body: string, run: (path: string) => Promise<void> | void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'deposit-test-'));
  const path = join(dir, 'document-v0.0.0-test.pdf');
  writeFileSync(path, body);
  return Promise.resolve(run(path)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

function withTempRegistry(run: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'deposit-registry-'));
  try {
    run(join(dir, 'deposits.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ render */

test('this repository renders a Figshare payload that passes the vendored schema', () => {
  const ir = repositoryIr();
  const payload = validateArticlePayload(buildArticlePayload(ir));

  assert.equal(payload.defined_type, 'preprint', 'the canonical resourceType maps to Figshare\'s preprint');
  assert.equal(payload.title, ir.title);
  assert.deepEqual(payload.keywords, [...ir.keywords]);
  assert.equal(payload.authors.length, ir.authors.length);
  assert.equal(payload.authors[0].first_name, ir.authors[0]['given-names']);
  assert.equal(payload.authors[0].last_name, ir.authors[0]['family-names']);
  assert.ok(payload.description.includes(mirrorMarker(ir.version)), 'the provenance marker is in the description');
  assert.ok(payload.description.includes('&amp;') || !ir.abstract.includes('&'), 'the abstract is HTML-escaped');
  assert.deepEqual(payload.references, [ir.repositoryCode], 'references are links, not bibliography entries');
  assert.equal(payload.related_materials?.[0]?.identifier, ir.doi);
  assert.equal(payload.related_materials?.[0]?.relation, 'IsIdenticalTo');
  assert.equal(payload.license, undefined, 'no license id before the live lookup — ids are never guessed');
});

test('an unmapped resourceType and a malformed ORCID both fail before any network call', async () => {
  const ir = repositoryIr();

  // (a) a canonical value with no Figshare mapping
  const unmapped = { ...ir, resourceType: 'thesis' as unknown as ReleaseMetadata['resourceType'] };
  const firstTransport = new FakeTransport();
  await assert.rejects(
    () => depositToFigshare({ ir: unmapped, token: TOKEN, transport: firstTransport, files: [] }),
    /no Figshare defined_type/
  );
  assert.equal(firstTransport.calls.length, 0, 'zero network calls for an unmapped resourceType');

  // (b) an iD the raw file's own gate would also reject
  const malformed = {
    ...ir,
    authors: ir.authors.map((author, index) =>
      index === 0 ? { ...author, orcid: 'https://orcid.org/not-an-orcid' } : author
    ) as ReleaseMetadata['authors']
  };
  const secondTransport = new FakeTransport();
  await assert.rejects(
    () => depositToFigshare({ ir: malformed, token: TOKEN, transport: secondTransport, files: [] }),
    /figshare payload failed/
  );
  assert.equal(secondTransport.calls.length, 0, 'zero network calls for an invalid payload (§8.4)');
});

test('a missing release asset fails before the article exists', async () => {
  const ir = repositoryIr();
  const transport = new FakeTransport(() => jsonResponse(200, []));
  await assert.rejects(
    () =>
      depositToFigshare({
        ir,
        token: TOKEN,
        transport,
        files: ['build/document-v0.0.0-does-not-exist.pdf']
      }),
    /release asset missing/
  );
  assert.equal(transport.calls.length, 0, 'zero network calls when the asset set is incomplete');
});

/* -------------------------------------------------------------- idempotency */

test('the guard finds an existing mirror and creates nothing', async () => {
  const ir = repositoryIr();
  const marker = mirrorMarker(ir.version);
  const transport = new FakeTransport(request => {
    if (request.method === 'POST' && request.url === `${API}/account/articles/search`) {
      return jsonResponse(200, [{ id: 7, title: ir.title }, { id: 8, title: 'Some other work' }]);
    }
    if (request.method === 'GET' && request.url === `${API}/account/articles/7`) {
      return jsonResponse(200, {
        id: 7,
        title: ir.title,
        description: `<p>${ir.abstract}</p>\n<p>${marker} — mirrored from ${ir.repositoryCode}</p>`,
        doi: '10.6084/m9.figshare.70000001',
        url_public_html: 'https://figshare.com/articles/preprint/70000001'
      });
    }
    if (request.method === 'GET' && request.url === `${API}/account/articles/7/files`) {
      return jsonResponse(200, [
        { id: 55, name: 'document-v0.9.0.pdf', computed_md5: '0badc0de' },
        { id: 56, name: 'checksums.txt', supplied_md5: 'feedface' }
      ]);
    }
    return undefined;
  });

  const outcome = await depositToFigshare({ ir, token: TOKEN, transport, files: [] });

  assert.equal(outcome.skipped, true);
  assert.equal(outcome.entry.depositId, 7);
  assert.equal(outcome.entry.doi, '10.6084/m9.figshare.70000001');
  assert.deepEqual(outcome.entry.files, [
    { name: 'document-v0.9.0.pdf', id: 55, md5: '0badc0de' },
    { name: 'checksums.txt', id: 56, md5: 'feedface' }
  ]);
  assert.equal(
    transport.callsTo('POST', `${API}/account/articles`).length,
    0,
    'no article was created for a version that already exists'
  );
});

/* ---------------------------------------------------------------- full run */

test('the deposit runs create → upload → publish → DOI, recording the entry', async () => {
  const ir = repositoryIr();
  const assetBody = 'not-a-real-pdf-but-a-real-byte-string';
  const expectedMd5 = createHash('md5').update(assetBody).digest('hex');

  await withTempFile(assetBody, async asset => {
    const created: Record<string, unknown>[] = [];
    const transport = new FakeTransport(request => {
      const { method, url } = request;
      if (method === 'POST' && url === `${API}/account/articles/search`) return jsonResponse(200, []);
      if (method === 'GET' && url === `${API}/licenses`) {
        return jsonResponse(200, [
          { value: 1, name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
          { value: 10, name: 'MIT', url: 'https://opensource.org/licenses/MIT' }
        ]);
      }
      if (method === 'POST' && url === `${API}/account/articles`) {
        created.push(JSON.parse(String(request.body)) as Record<string, unknown>);
        return jsonResponse(201, { entity_id: 4242, location: `${API}/account/articles/4242`, warnings: [] });
      }
      if (method === 'POST' && url === `${API}/account/articles/4242/files`) {
        return jsonResponse(201, { location: 'https://uploads.figshare.com/upload/abc' });
      }
      if (method === 'GET' && url === 'https://uploads.figshare.com/upload/abc') {
        return jsonResponse(200, {
          id: 99,
          upload_url: 'https://uploads.figshare.com/upload/abc',
          parts: [{ partNo: 1, startOffset: 0, endOffset: Buffer.byteLength(assetBody) - 1 }]
        });
      }
      if (method === 'PUT' && url === 'https://uploads.figshare.com/upload/abc/1') {
        return jsonResponse(200, '');
      }
      if (method === 'POST' && url === `${API}/account/articles/4242/files/99`) {
        return jsonResponse(202, '');
      }
      if (method === 'POST' && url === `${API}/account/articles/4242/publish`) {
        return jsonResponse(201, { entity_id: 4242, location: `${API}/articles/4242`, warnings: [] });
      }
      if (method === 'GET' && url === `${API}/articles/4242`) {
        return jsonResponse(200, {
          id: 4242,
          title: ir.title,
          doi: '10.6084/m9.figshare.42424242',
          url_public_html: 'https://figshare.com/articles/preprint/42424242'
        });
      }
      return undefined;
    });

    const outcome = await depositToFigshare({ ir, token: TOKEN, transport, files: [asset] });

    assert.equal(outcome.skipped, false);
    assert.equal(outcome.entry.target, 'figshare');
    assert.equal(outcome.entry.version, ir.version);
    assert.equal(outcome.entry.depositId, 4242);
    assert.equal(outcome.entry.doi, '10.6084/m9.figshare.42424242');
    assert.equal(outcome.entry.url, 'https://figshare.com/articles/preprint/42424242');
    assert.match(outcome.entry.timestamp, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/, 'UTC event timestamp');
    assert.deepEqual(outcome.entry.files, [
      { name: 'document-v0.0.0-test.pdf', id: 99, md5: expectedMd5 }
    ]);

    // The create body is the schema-validated payload, license resolved from
    // the server's own list (id 1 — never a hardcoded number).
    assert.equal(created.length, 1);
    const sent = created[0];
    assert.equal(sent.defined_type, 'preprint');
    assert.equal(sent.license, 1);
    assert.equal((sent.authors as { orcid_id?: string }[])[0].orcid_id, '0009-0000-2845-5486');

    // The part upload is a bare PUT: no Authorization header may reach the
    // presigned host, or the signature breaks.
    const put = transport.callsTo('PUT', 'https://uploads.figshare.com/upload/abc/1');
    assert.equal(put.length, 1);
    assert.equal(put[0].headers?.Authorization, undefined);

    // Every state-changing call carried the token the documented way.
    for (const call of transport.calls) {
      if (call.url.startsWith(API) && call.method !== 'GET') {
        assert.equal(call.headers?.Authorization, `token ${TOKEN}`, `${call.method} ${call.url}`);
      }
    }
  });
});

test('a failed publish reports no token and discards the draft it created', async () => {
  const ir = repositoryIr();
  const assetBody = 'bytes';
  await withTempFile(assetBody, async asset => {
    const transport = new FakeTransport(request => {
      const { method, url } = request;
      if (method === 'POST' && url === `${API}/account/articles/search`) return jsonResponse(200, []);
      if (method === 'GET' && url === `${API}/licenses`) {
        return jsonResponse(200, [{ value: 1, name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }]);
      }
      if (method === 'POST' && url === `${API}/account/articles`) {
        return jsonResponse(201, { entity_id: 777, location: `${API}/account/articles/777`, warnings: [] });
      }
      if (method === 'POST' && url === `${API}/account/articles/777/files`) {
        return jsonResponse(201, { location: 'https://uploads.figshare.com/upload/x' });
      }
      if (method === 'GET' && url === 'https://uploads.figshare.com/upload/x') {
        return jsonResponse(200, {
          id: 5,
          parts: [{ partNo: 1, startOffset: 0, endOffset: Buffer.byteLength(assetBody) - 1 }]
        });
      }
      if (method === 'PUT' && url === 'https://uploads.figshare.com/upload/x/1') {
        return jsonResponse(200, '');
      }
      if (method === 'POST' && url === `${API}/account/articles/777/files/5`) return jsonResponse(202, '');
      if (method === 'POST' && url === `${API}/account/articles/777/publish`) {
        return jsonResponse(500, '{"message":"maintenance"}');
      }
      return undefined;
    });

    await assert.rejects(
      () => depositToFigshare({ ir, token: TOKEN, transport, files: [asset] }),
      (error: Error) => {
        assert.ok(!error.message.includes(TOKEN), 'the token never reaches an error message');
        assert.match(error.message, /publish article 777 failed: HTTP 500/);
        return true;
      }
    );
    assert.equal(
      transport.callsTo('DELETE', `${API}/account/articles/777`).length,
      1,
      'the unpublished draft is discarded instead of being left behind'
    );
  });
});

test('the documented entry point runs offline: `pnpm run deposit -- --dry-run`', () => {
  // The §7 contract is that the Action and a laptop run the SAME entry point.
  // Exercised here (not only in CI) so a broken CLI fails `validate` instead
  // of the first release: it validates the payload, resolves the assets and
  // exits 0 without a single network call.
  const entriesBefore = readRegistry(REGISTRY_PATH).entries.length;
  const result = spawnSync('pnpm', ['run', 'deposit', '--', '--dry-run'], {
    encoding: 'utf8',
    timeout: 120_000
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  assert.equal(result.status, 0, `dry run must exit 0:\n${output}`);
  assert.match(output, /dry run — payload validated, no network call made/);
  assert.match(output, /"defined_type": "preprint"/);
  assert.ok(!output.includes(TOKEN), 'no token is ever printed');
  assert.equal(
    readRegistry(REGISTRY_PATH).entries.length,
    entriesBefore,
    'a dry run records nothing'
  );
});


test('the license id is matched exactly, and absent when it cannot be', () => {
  const licenses = [
    { value: 1, name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    { value: 5, name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
    { value: 9, name: 'MIT', url: 'https://opensource.org/licenses/MIT' }
  ];

  assert.equal(resolveLicenseId('CC-BY-4.0', licenses), 1, 'SPDX id matches the license name');
  assert.equal(resolveLicenseId('CC-BY-NC-4.0', licenses), 5, 'the NC variant does not alias to BY');
  assert.equal(resolveLicenseId('MIT', licenses), 9);
  assert.equal(resolveLicenseId('Apache-2.0', licenses), undefined, 'unknown SPDX id → omitted, never guessed');
  assert.equal(
    resolveLicenseId('CC-BY-4.0', [
      { value: 1, name: 'CC BY 4.0', url: 'https://example.org/licenses/by/4.0/' },
      { value: 2, name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }
    ]),
    undefined,
    'an ambiguous match is treated as no match'
  );
});

/* ---------------------------------------------------------------- registry */

test('the registry is append-only and round-trips its entries', () => {
  withTempRegistry(path => {
    assert.deepEqual(readRegistry(path).entries, [], 'a missing registry reads as empty');

    const first = {
      target: 'figshare' as const,
      version: '1.0.0',
      depositId: 10,
      doi: '10.6084/m9.figshare.1',
      timestamp: '2026-12-08T00:00:00.000Z',
      files: [{ name: 'a.pdf', id: 1, md5: 'aa' }]
    };
    appendEntry(first, path);
    appendEntry({ ...first, version: '1.1.0', depositId: 11, doi: '10.6084/m9.figshare.2' }, path);

    const registry = readRegistry(path);
    assert.deepEqual(registry.entries.map(entry => entry.version), ['1.0.0', '1.1.0']);
    assert.equal(findEntry(registry, 'figshare', '1.1.0')?.depositId, 11);
    assert.equal(findEntry(registry, 'figshare', '9.9.9'), undefined);
    assert.match(registry.description, /append-only/i);

    assert.throws(
      () => appendEntry(first, path),
      /already records figshare 1\.0\.0/,
      'a duplicate (target, version) is refused rather than rewritten'
    );
    assert.equal(readRegistry(path).entries.length, 2, 'the refused append changed nothing');
  });
});

/* -------------------------------------------------------------- dataverse */

const DV_TOKEN = 'super-secret-dataverse-token';
const CONTACT_EMAIL = 'deposit@example.org';
const DV_SCHEMA_PATH = 'scripts/schemas/dataverse-dataset-schema.json';

const HARVARD: DataverseTarget = {
  id: 'HARVARD',
  name: 'Harvard Dataverse',
  baseUrl: 'https://dataverse.harvard.edu',
  parent: 'root'
};

const DATASEVERSENL: DataverseTarget = {
  id: 'DATAVERSENL',
  name: 'DataverseNL',
  baseUrl: 'https://dataverse.nl',
  parent: 'root'
};

const DV = HARVARD.baseUrl;

function datasetPayload(target: DataverseTarget = HARVARD): DataverseDatasetPayload {
  return validateDatasetPayload(buildDatasetPayload(repositoryIr(), target, CONTACT_EMAIL));
}

/** Every field of the citation block, by `typeName`. */
function citationFields(payload: DataverseDatasetPayload): Record<string, DataverseField> {
  const byName: Record<string, DataverseField> = {};
  for (const field of payload.datasetVersion.metadataBlocks.citation.fields) byName[field.typeName] = field;
  return byName;
}

/** The documented `DataverseClient` sequence, scripted once for every test. */
function dataverseRoutes(
  ir: ReleaseMetadata,
  created: { id: number; pid: string },
  publishStatus: number
): (request: HttpRequest) => HttpResponse | undefined {
  const marker = encodeURIComponent(mirrorMarker(ir.version));
  const pid = encodeURIComponent(created.pid);
  const schema = JSON.parse(readFileSync(DV_SCHEMA_PATH, 'utf8')) as object;
  return request => {
    const { method, url } = request;
    if (method === 'GET' && url === `${DV}/api/dataverses/root/datasetSchema`) {
      // The §6 dynamic endpoint, wrapped in Dataverse's { status, data } envelope.
      return jsonResponse(200, { status: 'OK', data: schema });
    }
    if (method === 'GET' && url.startsWith(`${DV}/api/search?q=${marker}`)) {
      return jsonResponse(200, { status: 'OK', data: { items: [] } });
    }
    if (method === 'GET' && url === `${DV}/api/licenses`) {
      return jsonResponse(200, {
        status: 'OK',
        data: [
          { id: 1, name: 'CC0 1.0', uri: 'http://creativecommons.org/publicdomain/zero/1.0', active: true, rightsIdentifier: 'CC0-1.0' },
          { id: 6, name: 'CC BY 4.0', uri: 'http://creativecommons.org/licenses/by/4.0', active: true }
        ]
      });
    }
    if (method === 'POST' && url === `${DV}/api/dataverses/root/datasets`) {
      return jsonResponse(200, { status: 'OK', data: { id: created.id, persistentId: created.pid } });
    }
    if (method === 'POST' && url === `${DV}/api/datasets/:persistentId/add?persistentId=${pid}`) {
      return jsonResponse(201, { status: 'OK', data: { id: 501 } });
    }
    if (method === 'POST' && url === `${DV}/api/datasets/:persistentId/actions/:publish?persistentId=${pid}&type=major`) {
      return jsonResponse(publishStatus, { status: 'OK', data: {} });
    }
    if (method === 'POST' && url === `${DV}/api/datasets/:persistentId/submitForReview?persistentId=${pid}`) {
      return jsonResponse(200, { status: 'OK', data: {} });
    }
    if (method === 'GET' && url === `${DV}/api/datasets/:persistentId/?persistentId=${pid}`) {
      return jsonResponse(200, {
        status: 'OK',
        data: {
          id: created.id,
          persistentId: created.pid,
          persistentUrl: `https://doi.org/${created.pid.replace(/^doi:/, '')}`,
          latestVersion: { versionState: publishStatus === 200 ? 'RELEASED' : 'IN_REVIEW' }
        }
      });
    }
    return undefined;
  };
}

async function withTempRegistryAsync<T>(run: (path: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'deposit-registry-'));
  try {
    return await run(join(dir, 'deposits.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('this repository renders a Dataverse dataset payload that passes the vendored schema', () => {
  const ir = repositoryIr();
  const payload = validateDatasetPayload(buildDatasetPayload(ir, HARVARD, CONTACT_EMAIL));
  const fields = citationFields(payload);

  assert.equal(
    payload.datasetVersion.license,
    undefined,
    'no license before the live lookup — licenses are never guessed'
  );
  assert.equal(fields.title.value, ir.title);
  assert.deepEqual(fields.subject.value, ['Computer and Information Science']);
  assert.equal((fields.keyword.value as Record<string, DataverseField>[]).length, ir.keywords.length);
  assert.equal((fields.author.value as Record<string, DataverseField>[]).length, ir.authors.length);
  assert.equal(
    (fields.author.value as Record<string, DataverseField>[])[0].authorIdentifier.value,
    '0009-0000-2845-5486',
    'the ORCID prefix is stripped, exactly as the raw file would pass it'
  );

  const contact = (fields.datasetContact.value as Record<string, DataverseField>[])[0];
  assert.equal(contact.datasetContactEmail.value, 'deposit@example.org', 'the point of contact comes from the catalog');
  assert.ok(contact.datasetContactName.value, 'a contact name is required by the instance');

  const description = (fields.dsDescription.value as Record<string, DataverseField>[])[0].dsDescriptionValue
    .value as string;
  assert.ok(description.includes(mirrorMarker(ir.version)), 'the provenance marker is in the description');
  assert.ok(description.includes(ir.abstract), 'the abstract is the description');

  assert.deepEqual(fields.language.value, ['English'], 'ISO 639-2 `eng` maps to the instance vocabulary');
  assert.deepEqual(fields.relatedMaterial.value, [
    `Zenodo record of the same work — concept DOI ${ir.doi}`
  ]);
});

test('an unmapped resourceType and a missing contact email fail before any network call', async () => {
  const ir = repositoryIr();

  const unmapped = { ...ir, resourceType: 'thesis' as unknown as ReleaseMetadata['resourceType'] };
  const firstTransport = new FakeTransport();
  await assert.rejects(
    () => depositToDataverse({ ir: unmapped, target: HARVARD, token: DV_TOKEN, transport: firstTransport, files: [], contactEmail: CONTACT_EMAIL }),
    /no Dataverse subject/
  );
  assert.equal(firstTransport.calls.length, 0, 'zero network calls for an unmapped resourceType');

  const secondTransport = new FakeTransport();
  await assert.rejects(
    () =>
      depositToDataverse({
        ir,
        target: HARVARD,
        token: DV_TOKEN,
        transport: secondTransport,
        files: [],
        contactEmail: ''
      }),
    /contactEmail/
  );
  assert.equal(secondTransport.calls.length, 0, 'zero network calls without a point of contact (§8.4)');
});

test('the vendored schema rejects a payload missing a required citation field', () => {
  const broken = datasetPayload();
  broken.datasetVersion.metadataBlocks.citation.fields = broken.datasetVersion.metadataBlocks.citation.fields.filter(
    field => field.typeName !== 'subject'
  );
  assert.throws(
    () => validateDatasetPayload(broken),
    /dataverse payload failed scripts\/schemas\/dataverse-dataset-schema.json validation/,
    'the offline gate names the schema it failed'
  );
});

test('the deposit runs create → upload → publish → read-back, recording the entry', async () => {
  const ir = repositoryIr();
  const assetBody = 'not-a-real-pdf-but-a-real-byte-string';

  await withTempFile(assetBody, async asset => {
    const created: Record<string, unknown>[] = [];
    const routes = dataverseRoutes(ir, { id: 4242, pid: 'doi:10.5072/FK2/TEST42' }, 200);
    const transport = new FakeTransport(request => {
      if (request.method === 'POST' && request.url === `${DV}/api/dataverses/root/datasets`) {
        created.push(JSON.parse(String(request.body)) as Record<string, unknown>);
      }
      return routes(request);
    });

    const outcome = await depositToDataverse({
      ir,
      target: HARVARD,
      token: DV_TOKEN,
      transport,
      files: [asset],
      contactEmail: CONTACT_EMAIL
    });

    assert.equal(outcome.skipped, false);
    assert.equal(outcome.status, 'published');
    assert.equal(outcome.entry.target, 'dataverse:HARVARD');
    assert.equal(outcome.entry.version, ir.version);
    assert.equal(outcome.entry.depositId, 4242);
    assert.equal(outcome.entry.doi, '10.5072/FK2/TEST42', 'the doi: prefix is stripped, as the family stores DOIs');
    assert.equal(outcome.entry.url, 'https://doi.org/10.5072/FK2/TEST42');
    assert.equal(outcome.entry.status, 'published');
    assert.match(outcome.entry.timestamp, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/, 'UTC event timestamp');
    assert.deepEqual(outcome.entry.files, [{ name: 'document-v0.0.0-test.pdf', id: 501 }]);

    assert.equal(created.length, 1);
    const sent = created[0] as { datasetVersion: { license?: { name: string }; metadataBlocks: { citation: { fields: unknown[] } } } };
    assert.deepEqual(sent.datasetVersion.license, {
      name: 'CC BY 4.0',
      uri: 'http://creativecommons.org/licenses/by/4.0'
    }, 'the license comes from the instance\'s own list, matched by SPDX id');
    assert.ok(
      sent.datasetVersion.metadataBlocks.citation.fields.length >= 6,
      'title, author, datasetContact, dsDescription, subject, keyword at least'
    );

    // Every call carried the token the documented way — never in the URL.
    for (const call of transport.calls) {
      assert.equal(call.headers?.['X-Dataverse-key'], DV_TOKEN, `${call.method} ${call.url}`);
      assert.ok(!call.url.includes(DV_TOKEN), 'the token never appears in a URL');
    }

    // The multipart upload names the release asset, and the publish is major.
    const upload = transport.calls.find(call => call.url.includes('/api/datasets/:persistentId/add?'));
    assert.ok(upload, 'the release asset was uploaded');
    const body = Buffer.from(upload.body as Uint8Array).toString('utf8');
    assert.match(body, /name="file"; filename="document-v0\.0\.0-test\.pdf"/);
    assert.ok(body.includes(assetBody), 'the file bytes are the uploaded bytes');
    assert.match(String(upload.headers?.['Content-Type']), /^multipart\/form-data; boundary=/);
    assert.equal(
      transport.calls.filter(call => call.url.includes('actions/:publish')).length,
      1,
      'exactly one publish'
    );
    assert.match(
      String(transport.calls.find(call => call.url.includes('actions/:publish'))?.url),
      /type=major$/,
      'the first version of a dataset publishes as major'
    );
  });
});

test('a publish the instance routes to review is recorded as pending-review, not a failure', async () => {
  const ir = repositoryIr();
  await withTempRegistryAsync(async path => {
    const transport = new FakeTransport(dataverseRoutes(ir, { id: 77, pid: 'doi:10.5072/FK2/REVIEW1' }, 202));
    const result = await runDataverseDeposits({
      ir,
      targets: [HARVARD],
      env: { DATAVERSE_HARVARD_TOKEN: DV_TOKEN },
      transport,
      files: [],
      contactEmail: CONTACT_EMAIL,
      registryPath: path
    });

    assert.deepEqual(result.failures, [], 'a review-gated publish is not a failure');
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].status, 'pending-review');
    assert.equal(result.entries[0].depositId, 77);
    assert.equal(readRegistry(path).entries[0].status, 'pending-review');
  });
});

test('a publish refused with 403 falls back to the documented Submit for Review', async () => {
  const ir = repositoryIr();
  const gated = dataverseRoutes(ir, { id: 91, pid: 'doi:10.5072/FK2/GATED9' }, 403);
  const transport = new FakeTransport(request => {
    const response = gated(request);
    if (response) return response;
    return undefined;
  });

  const outcome = await depositToDataverse({
    ir,
    target: HARVARD,
    token: DV_TOKEN,
    transport,
    files: [],
    contactEmail: CONTACT_EMAIL
  });

  assert.equal(outcome.status, 'pending-review');
  assert.equal(outcome.entry.status, 'pending-review');
  assert.equal(
    transport.callsTo('POST', `${DV}/api/datasets/:persistentId/submitForReview?persistentId=${encodeURIComponent('doi:10.5072/FK2/GATED9')}`).length,
    1,
    'the UI\'s Submit for Review is the documented equivalent'
  );
  assert.equal(
    transport.callsTo('DELETE', `${DV}/api/datasets/91/versions/:draft`).length,
    0,
    'a review-pending dataset is NOT discarded'
  );
});

test('two instances: the one with a token deposits, the one without is skipped', async () => {
  const ir = repositoryIr();
  await withTempRegistryAsync(async path => {
    const transport = new FakeTransport(dataverseRoutes(ir, { id: 4242, pid: 'doi:10.5072/FK2/MULTI1' }, 200));
    const env = { DATAVERSE_HARVARD_TOKEN: DV_TOKEN };

    const result = await runDataverseDeposits({
      ir,
      targets: [HARVARD, DATASEVERSENL],
      env,
      transport,
      files: [],
      contactEmail: CONTACT_EMAIL,
      registryPath: path
    });

    assert.deepEqual(result.failures, [], 'a target without a token never fails the run');
    assert.deepEqual(
      result.skipped.map(skip => [skip.target, skip.reason]),
      [['dataverse:DATAVERSENL', 'no token']]
    );
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].target, 'dataverse:HARVARD');
    assert.equal(resolveDataverseToken('HARVARD', env), DV_TOKEN);
    assert.equal(resolveDataverseToken('DATAVERSENL', env), undefined);

    // The decisive assertion: not a single request reached the tokenless instance.
    assert.ok(transport.calls.length > 0, 'the configured instance was actually deposited to');
    for (const call of transport.calls) {
      assert.ok(call.url.startsWith(DV), `unexpected call outside ${DV}: ${call.url}`);
    }
    assert.equal(readRegistry(path).entries.length, 1, 'only the configured instance was recorded');
  });
});

test('the catalog maps every instance to the secret name GitHub holds', () => {
  const targets = loadDataverseTargets();
  const byId = Object.fromEntries(targets.map(target => [target.id, target.baseUrl]));

  assert.equal(byId.HARVARD, 'https://dataverse.harvard.edu');
  assert.equal(byId.DATAVERSENL, 'https://dataverse.nl');
  assert.equal(byId.RECHERCHEGOUVFR, 'https://entrepot.recherche.data.gouv.fr');
  assert.equal(
    targets.find(target => target.id === 'HARVARD')?.parent,
    'omega-pcf',
    'Harvard renamed its root: datasets go under the omega-pcf collection, never root'
  );
  for (const target of targets) {
    assert.ok(!target.id.includes('_'), `${target.id} must not carry an underscore: it is the secret-name fragment`);
    assert.ok(target.baseUrl.startsWith('https://'), `${target.id} must be an https instance`);
  }

  assert.equal(dataverseSecretName('HARVARD'), 'DATAVERSE_HARVARD_TOKEN');
  assert.equal(dataverseSecretName('DATAVERSENL'), 'DATAVERSE_DATAVERSENL_TOKEN');
  assert.equal(dataverseSecretName('RECHERCHEGOUVFR'), 'DATAVERSE_RECHERCHEGOUVFR_TOKEN');
  assert.equal(resolveDataverseToken('HARVARD', {}), undefined, 'an absent secret reads as "no token"');
  assert.equal(resolveDataverseToken('HARVARD', { DATAVERSE_HARVARD_TOKEN: '  ' }), undefined, 'so does a blank one');
});

test('the license is matched by SPDX id or by name, and absent when it cannot be', () => {
  const licenses = [
    {
      id: 1,
      name: 'CC0 1.0',
      uri: 'http://creativecommons.org/publicdomain/zero/1.0',
      active: true,
      rightsIdentifier: 'CC0-1.0'
    },
    { id: 6, name: 'CC BY 4.0', uri: 'http://creativecommons.org/licenses/by/4.0', active: true },
    { id: 9, name: 'MIT', uri: 'https://opensource.org/licenses/MIT', active: false }
  ];

  assert.deepEqual(resolveLicense('CC-BY-4.0', licenses), {
    name: 'CC BY 4.0',
    uri: 'http://creativecommons.org/licenses/by/4.0'
  });
  assert.equal(resolveLicense('CC0-1.0', licenses)?.name, 'CC0 1.0', 'rightsIdentifier matches the SPDX id exactly');
  assert.equal(resolveLicense('MIT', licenses), undefined, 'an inactive license is not eligible');
  assert.equal(resolveLicense('Apache-2.0', licenses), undefined, 'unknown SPDX id → the deposit stops, no guess');
  assert.equal(
    resolveLicense('CC-BY-4.0', [
      { id: 6, name: 'CC BY 4.0', uri: 'http://creativecommons.org/licenses/by/4.0', active: true },
      { id: 12, name: 'CC BY 4.0', uri: 'http://creativecommons.org/licenses/by/4.0/', active: true }
    ]),
    undefined,
    'an ambiguous match is treated as no match'
  );
});

test('the registry records a Dataverse instance as its own append-only target', () => {
  withTempRegistry(path => {
    const entry = {
      target: 'dataverse:HARVARD' as const,
      version: '1.0.0',
      depositId: 7,
      doi: '10.5072/FK2/ABC123',
      timestamp: '2026-12-08T00:00:00.000Z',
      status: 'pending-review' as const
    };
    appendEntry(entry, path);

    const registry = readRegistry(path);
    assert.equal(findEntry(registry, 'dataverse:HARVARD', '1.0.0')?.depositId, 7);
    assert.equal(registry.entries[0].status, 'pending-review');
    assert.equal(findEntry(registry, 'dataverse:DATAVERSENL', '1.0.0'), undefined);
    assert.throws(
      () => appendEntry(entry, path),
      /already records dataverse:HARVARD 1\.0\.0/,
      'a duplicate (instance, version) is refused rather than rewritten'
    );
  });
});

test('an unknown --target fails offline and names the ids the catalog carries', () => {
  const result = spawnSync('pnpm', ['run', 'deposit', '--', '--target', 'dataverse:NOPE'], {
    encoding: 'utf8',
    timeout: 120_000
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  assert.equal(result.status, 1, `an unknown target must exit 1:\n${output}`);
  assert.match(output, /unknown Dataverse target "NOPE"/);
  assert.match(output, /HARVARD/);
});
