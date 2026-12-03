/**
 * The printed keyword line and its declaration in package.json.
 *
 * `package.json.metadata.keywordsPrinted` declares the exact body of
 * `\keywords{...}` in `main.tex`; `package.json.keywords` is the catalog list
 * for `CITATION.cff` and `.zenodo.json`.  The two lists serve different
 * consumers and may legitimately differ (the catalog can be richer; the
 * printed line is manuscript).  What must never drift is the printed line
 * against its declaration: the comparison is verbatim after whitespace
 * collapsing — no case folding, no TeX unescaping — so any divergence fails
 * loudly instead of being papered over by a normalisation heuristic.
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

function keywordsBody(tex: string): string {
  const marker = '\\keywords{';
  const start = tex.indexOf(marker) + marker.length;
  assert.notEqual(start - 1, -1, 'main.tex has no \\keywords{...} line');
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
  const pkg = JSON.parse(repoFile('package.json')) as {
    metadata?: { keywordsPrinted?: string };
  };
  const declared = pkg.metadata?.keywordsPrinted;
  assert.ok(declared, 'package.json.metadata.keywordsPrinted must declare the printed line');
  const printed = keywordsBody(repoFile('main.tex'));
  assert.equal(
    printed,
    declared,
    'main.tex \\keywords{...} drifted from package.json.metadata.keywordsPrinted; ' +
      'the declaration is the owner — update one so both read the same'
  );
});

test('the catalog keywords are declared for the derived metadata', () => {
  const pkg = JSON.parse(repoFile('package.json')) as { keywords?: string[] };
  assert.ok(
    Array.isArray(pkg.keywords) && pkg.keywords.length > 0,
    'package.json.keywords feeds CITATION.cff and .zenodo.json; an absent catalog ' +
      'silently demotes CITATION.cff to owner of the keywords'
  );
});
