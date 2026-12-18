/**
 * The printed keyword line and its declaration in package.json.
 *
 * A DECLARED repository (multi-artifact build spec §2) carries one
 * `keywordsPrinted` per artifact, because the two documents print DIFFERENT
 * lines: `artifacts[].keywordsPrinted` is the exact body of that artifact's
 * own `\keywords{...}` line (spec §7 — the gate iterates the list).  The
 * primary's line used to live in `metadata.keywordsPrinted`, which the
 * multi-artifact wave retires into the declaration.
 *
 * `package.json.keywords` is the catalog list for `CITATION.cff` and
 * `.zenodo.json`.  The two lists serve different consumers and may
 * legitimately differ (the catalog can be richer; the printed line is
 * manuscript).  What must never drift is the printed line against its
 * declaration: the comparison is verbatim after whitespace collapsing — no
 * case folding, no TeX unescaping — so any divergence fails loudly instead of
 * being papered over by a normalisation heuristic.
 *
 * Brace counting is required: keyword lines carry inline math such as
 * `$\mathbb{F}_1$`, which a non-greedy regex would truncate at the first
 * closing brace.  This lives in the shared TS harness because `test:build`
 * runs in every repository of the family, while pytest does not.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { resolveArtifacts } from '../utils/artifacts.js';

function keywordsBody(tex: string): string {
  const marker = '\\keywords{';
  const start = tex.indexOf(marker) + marker.length;
  assert.notEqual(start - 1, -1, 'the source has no \\keywords{...} line');
  let depth = 1;
  let i = start;
  while (depth > 0) {
    if (tex[i] === '{') depth += 1;
    else if (tex[i] === '}') depth -= 1;
    i += 1;
  }
  return tex.slice(start, i - 1).replace(/\s+/g, ' ').trim();
}

function repoFile(name: string): string {
  return readFileSync(join(import.meta.dirname, '..', '..', name), 'utf8');
}

test('the printed keywords match their package.json declaration', () => {
  const pkg = JSON.parse(repoFile('package.json')) as Parameters<typeof resolveArtifacts>[0] & {
    metadata?: { keywordsPrinted?: string };
  };
  // A repository without the array keeps the historical owner of the line
  // (spec §5: the transition default must stay byte-identical, and that
  // includes this gate's input).
  if (!Array.isArray(pkg.artifacts) || pkg.artifacts.length === 0) {
    assert.ok(
      pkg.metadata?.keywordsPrinted,
      'package.json.metadata.keywordsPrinted must declare the printed line'
    );
  }
  // Every RESOLVED artifact (the declaration, or the transition default
  // through the same resolver the build uses) owns its own printed line.
  for (const artifact of resolveArtifacts(pkg)) {
    const printed = keywordsBody(repoFile(artifact.source));
    assert.equal(
      printed,
      artifact.keywordsPrinted,
      `${artifact.source} \\keywords{...} drifted from the declaration of artifact ` +
        `"${artifact.id}"; the declaration is the owner — update one so both read the same`
    );
  }
});

test('the catalog keywords are declared for the derived metadata', () => {
  const pkg = JSON.parse(repoFile('package.json')) as { keywords?: string[] };
  assert.ok(
    Array.isArray(pkg.keywords) && pkg.keywords.length > 0,
    'package.json.keywords feeds CITATION.cff and .zenodo.json; an absent catalog ' +
      'silently demotes CITATION.cff to owner of the keywords'
  );
});
