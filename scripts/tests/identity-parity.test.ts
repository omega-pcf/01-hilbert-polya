/**
 * Identity parity gate — SPEC-006 §8.2.
 *
 * CITATION.cff is fully derived from package.json (D-4), so at rest the two
 * must agree field-for-field: the projection is computed here the same way
 * `scripts/tasks/citation.ts` computes it, and any divergence fails loudly
 * instead of being papered over by the next build. This is what turns the
 * July-2026 class of defects — `license` and `repository-code` living
 * independently in two files, kept equal only by the discipline of hand
 * editing — into a build failure: edit one side without rebuilding and the
 * gate names the field.
 *
 * Excluded on purpose:
 *   - `version`: stamped by the release bump, not a projection of a hand-edited
 *     value (DEC-002 removed `date-released` from this list: since Option A
 *     landed, the release date IS a projection of package.json
 *     `metadata.dateReleased` and is gated below like every other field);
 *   - `references`: regenerated from citation.csl.json every sync (gated by
 *     `csl:check`), not from package.json.
 *
 * This lives in the shared TS harness because `test:build` runs in every
 * repository of the family, while pytest does not.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parse as parseYaml } from 'yaml';

function repoFile(name: string): string {
  return readFileSync(join(import.meta.dirname, '..', '..', name), 'utf8');
}

/** The projection citation.ts computes from package.json (SPEC-006 §4.4). */
function projection(): {
  title: string;
  authors: unknown;
  repositoryCode: string;
  license: string;
  keywords: unknown;
  abstract: string;
  doi?: string;
  identifiers?: unknown;
  dateReleased: string;
} {
  const pkg = JSON.parse(repoFile('package.json')) as {
    description: string;
    keywords: string[];
    license: string;
    repository: { url: string };
    metadata: {
      abstract: string;
      doi?: string;
      identifiers?: unknown;
      authors: unknown;
      dateReleased: string;
    };
  };
  assert.ok(pkg.description, 'package.json description must be non-empty (feeds CFF title)');
  assert.ok(pkg.license, 'package.json license must be non-empty (feeds CFF license)');
  assert.ok(
    Array.isArray(pkg.keywords) && pkg.keywords.length > 0,
    'package.json.keywords must be non-empty (feeds CFF keywords)'
  );
  assert.ok(
    pkg.repository?.url,
    'package.json repository.url must be non-empty (feeds CFF repository-code)'
  );
  return {
    title: pkg.description,
    authors: pkg.metadata.authors,
    repositoryCode: pkg.repository.url.replace(/\.git$/, '').replace(/\/$/, ''),
    license: pkg.license,
    keywords: pkg.keywords,
    abstract: pkg.metadata.abstract,
    doi: pkg.metadata.doi,
    identifiers: pkg.metadata.identifiers,
    dateReleased: pkg.metadata.dateReleased
  };
}

test('CITATION.cff identity fields equal their package.json projection', () => {
  const cff = parseYaml(repoFile('CITATION.cff')) as Record<string, unknown>;
  const want = projection();

  assert.equal(
    cff.title,
    want.title,
    'CITATION.cff title drifted from package.json description; the description is the owner — rebuild (`pnpm run metadata`) instead of editing the CFF'
  );
  assert.deepEqual(
    cff.authors,
    want.authors,
    'CITATION.cff authors drifted from package.json metadata.authors; the metadata block is the owner — rebuild instead of editing the CFF'
  );
  assert.equal(
    cff['repository-code'],
    want.repositoryCode,
    'CITATION.cff repository-code drifted from package.json repository.url; the url is the owner — rebuild instead of editing the CFF'
  );
  assert.equal(
    cff.license,
    want.license,
    'CITATION.cff license drifted from package.json license; the package.json value is the owner — rebuild instead of editing the CFF'
  );
  assert.deepEqual(
    cff.keywords,
    want.keywords,
    'CITATION.cff keywords drifted from package.json keywords; the catalog is the owner — rebuild instead of editing the CFF'
  );
  assert.equal(
    cff.abstract,
    want.abstract,
    'CITATION.cff abstract drifted from package.json metadata.abstract; the metadata block is the owner — rebuild instead of editing the CFF'
  );
  assert.equal(
    cff.doi,
    want.doi,
    'CITATION.cff doi drifted from package.json metadata.doi; the metadata block is the owner — rebuild instead of editing the CFF'
  );
  assert.deepEqual(
    cff.identifiers,
    want.identifiers,
    'CITATION.cff identifiers drifted from package.json metadata.identifiers; the metadata block is the owner — rebuild instead of editing the CFF'
  );
  assert.equal(
    cff['date-released'],
    want.dateReleased,
    'CITATION.cff date-released drifted from package.json metadata.dateReleased; the release date is written once by the release (DEC-002) and projected by every build — `pnpm run metadata` (or a build) restores it, never a hand edit'
  );
});
