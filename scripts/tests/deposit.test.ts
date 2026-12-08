/**
 * Deposit module tests — SPEC-006 §7 (identical entry point) and §8.4
 * (schema-validated before any network call; a payload that fails validation
 * deposits nothing).
 *
 * NO NETWORK: every Figshare call goes through the injected `HttpTransport`,
 * so these tests drive the whole flow — guard, license lookup, create, part
 * upload, publish, DOI read-back — against a scripted fake. That is what
 * makes them safe inside `pnpm run validate` (and inside the CI job, which
 * runs them before depositing).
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
