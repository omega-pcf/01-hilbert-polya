/**
 * The bibliography free-text fidelity gate — the invariant behind the
 * syncBibtex root fix in `scripts/tasks/citation.ts`.
 *
 * citation-js's value escaper deletes codepoints it has no table entry for
 * (`∞` vanished from the printed reference list) and NFKD-folds others
 * (`₁` -> `1`, `𝔽` -> `F`), silently, while every schema gate stayed green.
 * `renderBiblatex` must therefore carry every codepoint of a free-text
 * payload field into the generated `.bib`, transforming ONLY what is
 * payload-preserving: LaTeX special-character escaping, Unicode accent
 * sequences (citation-js's own `{\' e}` spelling — proven here so the fix
 * cannot regress legitimate conversions either), and biblatex
 * case-protection braces.
 *
 * The fixture is synthetic on purpose: one record carrying ∞, subscripts,
 * a Greek letter, an accented word, a double-struck letter, an ampersand
 * and a case-protected word — the measured damage classes plus the
 * transformations that must keep working.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBiblatex } from '../tasks/citation.js';
import type { CslItem } from '@citestyle/types';

const FIXTURE: CslItem = {
  id: 'fidelityprobe',
  type: 'article-journal',
  title:
    'Verbatim payload: w₁₊∞ over 𝔽₁, the α-field, Café naïve de Sitter R&D',
  author: [{ given: 'Ada', family: 'Lovelace' }],
  'container-title': 'Journal of ∞-Testing',
  issued: { 'date-parts': [[2026]] },
  volume: '7',
  page: '1-2',
  medium: 'Podcast'
};

/** citation-js never emits shortjournal for a conference entry, so this
 * record exercises the APPEND path: a payload carrier the entry type omits
 * must still land in the .bib, verbatim. */
const APPEND_FIXTURE: CslItem = {
  id: 'fidelityappend',
  type: 'paper-conference',
  title: 'Appending carriers',
  author: [{ given: 'Ada', family: 'Lovelace' }],
  'container-title': 'Proceedings of the ∞ Workshop',
  'container-title-short': 'Proc. ∞ Worksh.',
  issued: { 'date-parts': [[2026]] }
};

function render(): string {
  return renderBiblatex([FIXTURE, APPEND_FIXTURE]);
}

test('every measured damage class survives verbatim into the .bib', () => {
  const bib = render();
  // the classes the detector measured as lost or folded
  assert.ok(bib.includes('∞'), 'U+221E must reach the .bib (citation-js deletes it)');
  assert.ok(bib.includes('₁'), 'U+2081 must reach the .bib (NFKD folds it to 1)');
  assert.ok(bib.includes('₊'), 'U+208A must reach the .bib (NFKD folds it to +)');
  assert.ok(bib.includes('α'), 'U+03B1 must reach the .bib (citation-js rewrites it)');
  assert.ok(bib.includes('𝔽'), 'U+1D53D must reach the .bib (NFKD folds it to F)');
  // not only in the title: a literal-typed carrier as well
  assert.ok(
    bib.includes('journaltitle = {Journal of ∞-Testing}'),
    'container-title must carry its codepoints through journaltitle too'
  );
});

test('legitimate transformations are preserved', () => {
  const bib = render();
  // accent sequence in citation-js's own spelling: é -> {\' e}, ï -> {\" i}
  // (the capitalized word keeps its case-protection braces around it, the
  // formatter's own behaviour: {Caf}{\' e})
  assert.ok(bib.includes("{Caf}{\\' e}"), "é must still convert to {\\' e}");
  assert.ok(bib.includes('na{\\\" i}ve'), 'ï must still convert to {\\" i}');
  // LaTeX specials stay escaped (biblatex validity)
  assert.ok(bib.includes('\\&'), '& must stay escaped as \\&');
  assert.ok(!bib.includes('R&D'), 'a raw & must never reach the .bib');
  // case-protection braces on the title-typed field
  assert.ok(bib.includes('de {Sitter}'), 'case-protection braces must be kept');
  // the entry key is still the CSL id
  assert.ok(bib.includes('@article{fidelityprobe,'), 'the cite key must be the CSL id');
});

test('a carrier the entry type omits is appended verbatim', () => {
  const bib = render();
  // shortjournal is article-only for citation-js; the append must carry the
  // payload field — codepoints and all — into the conference entry
  assert.ok(
    bib.includes('shortjournal = {Proc. ∞ Worksh.}'),
    'an omitted carrier must be appended with its payload verbatim'
  );
  assert.ok(
    bib.includes('medium = {Podcast}'),
    'medium must reach the .bib whatever entry type citation-js chose'
  );
});
