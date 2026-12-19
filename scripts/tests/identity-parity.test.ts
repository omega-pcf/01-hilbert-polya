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

/**
 * R1 (DEC-002 Q5): the root `type` is schema-forced to `software`, so the
 * preprint identity of the WORK is carried by `preferred-citation` — the
 * block GitHub's "Cite this repository" renders instead of `[Computer
 * software]`.  It is a projection of the same package.json fields the root
 * projects, so it is gated here with them.
 */
test('CITATION.cff carries the preprint preferred-citation (R1 / DEC-002 Q5)', () => {
  const cff = parseYaml(repoFile('CITATION.cff')) as Record<string, any>;
  const want = projection();
  const pc = cff['preferred-citation'];

  assert.ok(
    pc,
    'CITATION.cff has no preferred-citation; GitHub would offer [Computer software] / @software for a preprint whose root type is schema-forced to `software` — rebuild (`pnpm run metadata`), never hand-edit'
  );
  assert.equal(
    pc.type,
    'article',
    'preferred-citation type must be `article`: `preprint` is absent from the reference enum of scripts/schemas/cff-schema.json, and `article` is the CSL Appendix III spelling for a work posted to a repository'
  );
  assert.equal(
    pc.title,
    want.title,
    'preferred-citation title drifted from package.json description; the description is the owner — rebuild instead of editing the CFF'
  );
  assert.deepEqual(
    pc.authors,
    want.authors,
    'preferred-citation authors drifted from package.json metadata.authors; the metadata block is the owner — rebuild instead of editing the CFF'
  );
  assert.equal(
    pc.year,
    Number(want.dateReleased.slice(0, 4)),
    'preferred-citation year must be the year of metadata.dateReleased (the release-owned date, DEC-002)'
  );
  if (want.doi) {
    assert.equal(
      pc.doi,
      want.doi,
      'preferred-citation doi drifted from package.json metadata.doi; the concept DOI is the preprint locator — rebuild instead of editing the CFF'
    );
  } else {
    assert.equal(
      pc.url,
      want.repositoryCode,
      'before the first deposit a repository without a concept DOI must point preferred-citation at repository-code, not at an invented locator'
    );
  }
});

/**
 * R1, first half: the Zenodo payload of a preprint is `upload_type:
 * publication` + `publication_type: preprint`, mapped from the canonical
 * `metadata.resourceType` (SPEC-006 §10.1 — the 2026-07 type flip-flop is
 * why the pairing lives in ZENODO_RESOURCE_TYPES behind this enum).  This is
 * the file the official Zenodo webhook reads on release, so the assertion
 * names the deposit vocabulary directly.
 */
test('.zenodo.json carries the preprint publication type (R1)', () => {
  const zenodo = JSON.parse(repoFile('.zenodo.json')) as Record<string, unknown>;
  const pkg = JSON.parse(repoFile('package.json')) as {
    metadata: { resourceType?: string };
  };

  assert.equal(
    pkg.metadata.resourceType,
    'preprint',
    'package.json metadata.resourceType is the canonical type of the work; every adapter maps it, none may invent one'
  );
  assert.equal(
    zenodo.upload_type,
    'publication',
    '.zenodo.json upload_type drifted from metadata.resourceType; the ZENODO_RESOURCE_TYPES map in citation.ts owns this pairing — rebuild instead of editing the payload'
  );
  assert.equal(
    zenodo.publication_type,
    'preprint',
    '.zenodo.json publication_type drifted from metadata.resourceType; the deposit must describe the work as a preprint, never as software'
  );
});
