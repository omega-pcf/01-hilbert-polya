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
 * cannot regress legitimate conversions either), biblatex
 * case-protection braces, and — for a biblatex LITERAL-LIST carrier — the
 * protective brace group that keeps a literal ` and ` from re-parsing as the
 * localized list separator.
 *
 * Every payload assertion is FIELD-SCOPED: it pins the `<field> = {…}` line
 * of ONE entry, not a bare `includes` over the file.  A bare `includes`
 * passes even with the stage-2 re-source disabled, because another carrier
 * of the same record carries the same codepoint.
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
  // A literal-list carrier whose payload CONTAINS the list delimiter: the
  // .bib must keep citation-js's `location = {{…}}` brace group, or biber
  // re-parses `and` and babel-spanish prints "Berkeley y Los Angeles".
  'publisher-place': 'Berkeley and Los Angeles',
  publisher: 'American Mathematical Society and FIZ Karlsruhe',
  issued: { 'date-parts': [[2026]] },
  volume: '7',
  page: '1-2',
  medium: 'Podcast'
};

/** citation-js never emits shortjournal for a conference entry, so this
 * record exercises the APPEND path: a payload carrier the entry type omits
 * must still land in the .bib, verbatim.  Its `publisher-place` carries NO
 * delimiter, which pins the other half of the list rule: a value without
 * ` and ` keeps citation-js's SINGLE braces — the fix must not over-escape.
 */
const APPEND_FIXTURE: CslItem = {
  id: 'fidelityappend',
  type: 'paper-conference',
  title: 'Appending carriers',
  author: [{ given: 'Ada', family: 'Lovelace' }],
  'container-title': 'Proceedings of the ∞ Workshop',
  'container-title-short': 'Proc. ∞ Worksh.',
  'publisher-place': 'Cambridge',
  issued: { 'date-parts': [[2026]] }
};

function render(): string {
  return renderBiblatex([FIXTURE, APPEND_FIXTURE]);
}

/**
 * The `\t<field> = {…}` line of ONE entry.
 *
 * Field-scoped on purpose: `bib.includes('∞')` is satisfied by any carrier
 * of any record, so it stays green while the stage-2 re-source is disabled
 * and the title has lost the payload.  Extracting the line of the named
 * entry and the named field makes the assertion say where the payload must
 * be, not merely that it exists somewhere.
 */
function fieldLine(bib: string, key: string, field: string): string {
  const at = bib.indexOf(`{${key},`);
  assert.notEqual(at, -1, `the .bib must contain the entry ${key}`);
  const next = bib.indexOf('\n@', at);
  const entry = bib.slice(at, next === -1 ? bib.length : next);
  const marker = '\n	' + field + ' = {';
  const start = entry.indexOf(marker);
  assert.notEqual(
    start,
    -1,
    `entry ${key} must carry a ${field} field (entry starts: ${entry.slice(0, 160)})`
  );
  // citation-js closes EVERY field line with a comma, the last one included.
  const lineStart = start + 1;
  const eol = entry.indexOf('\n', lineStart);
  const line = entry.slice(lineStart, eol === -1 ? entry.length : eol);
  assert.ok(
    line.endsWith('},') || line.endsWith('}'),
    `entry ${key}'s ${field} field must be a single line (got: ${line})`
  );
  return line;
}

test('every measured damage class survives verbatim into the .bib', () => {
  const bib = render();
  const title = fieldLine(bib, 'fidelityprobe', 'title');
  // the classes the detector measured as lost or folded — asserted on the
  // TITLE LINE: `journaltitle` of the same record carries ∞ too, so a bare
  // `includes` would pass with the title payload gone.
  assert.ok(title.includes('∞'), 'U+221E must reach title = {…} (citation-js deletes it)');
  assert.ok(title.includes('₁'), 'U+2081 must reach title = {…} (NFKD folds it to 1)');
  assert.ok(title.includes('₊'), 'U+208A must reach title = {…} (NFKD folds it to +)');
  assert.ok(title.includes('α'), 'U+03B1 must reach title = {…} (citation-js rewrites it)');
  assert.ok(title.includes('𝔽'), 'U+1D53D must reach title = {…} (NFKD folds it to F)');
  // not only in the title: a literal-typed carrier as well
  assert.ok(
    fieldLine(bib, 'fidelityprobe', 'journaltitle').includes(
      'journaltitle = {Journal of ∞-Testing}'
    ),
    'container-title must carry its codepoints through journaltitle too'
  );
});

test('legitimate transformations are preserved', () => {
  const bib = render();
  const title = fieldLine(bib, 'fidelityprobe', 'title');
  // accent sequence in citation-js's own spelling: é -> {\' e}, ï -> {\" i}
  // (the capitalized word keeps its case-protection braces around it, the
  // formatter's own behaviour: {Caf}{\' e})
  assert.ok(title.includes("{Caf}{\\' e}"), "é must still convert to {\\' e}");
  assert.ok(title.includes('na{\\\" i}ve'), 'ï must still convert to {\\" i}');
  // LaTeX specials stay escaped (biblatex validity)
  assert.ok(title.includes('\\&'), '& must stay escaped as \\&');
  assert.ok(!bib.includes('R&D'), 'a raw & must never reach the .bib');
  // case-protection braces on the title-typed field
  assert.ok(title.includes('de {Sitter}'), 'case-protection braces must be kept');
  // the entry key is still the CSL id
  assert.ok(bib.includes('@article{fidelityprobe,'), 'the cite key must be the CSL id');
});

test('a carrier the entry type omits is appended verbatim', () => {
  const bib = render();
  // shortjournal is article-only for citation-js; the append must carry the
  // payload field — codepoints and all — into the conference entry
  assert.equal(
    fieldLine(bib, 'fidelityappend', 'shortjournal'),
    '\tshortjournal = {Proc. ∞ Worksh.},',
    'an omitted carrier must be appended with its payload verbatim'
  );
  assert.equal(
    fieldLine(bib, 'fidelityprobe', 'medium'),
    '\tmedium = {Podcast},',
    'medium must reach the .bib whatever entry type citation-js chose'
  );
});

// BLOCKER: biblatex parses a LITERAL-LIST field (`["list", …)] in citation-js's
// own fieldTypes table, delimiter ` and `) as an AND-separated list, so the
// protective brace group citation-js wraps a delimiter-bearing value in must
// survive the stage-2 re-source.  Without it `location = {Berkeley and Los
// Angeles}` re-parses `and` as the localized separator and babel-spanish
// prints "Berkeley y Los Angeles" — already visible in 11-ledger's committed
// PDF entry [94].
test('literal-list carriers keep biblatex’s protective brace group', () => {
  const bib = render();
  assert.equal(
    fieldLine(bib, 'fidelityprobe', 'location'),
    '\tlocation = {{Berkeley and Los Angeles}},',
    'a list carrier containing " and " must keep the double brace group'
  );
  assert.equal(
    fieldLine(bib, 'fidelityprobe', 'publisher'),
    '\tpublisher = {{American Mathematical Society and FIZ Karlsruhe}},',
    'a list carrier containing " and " must keep the double brace group'
  );
  // The other half: a list carrier WITHOUT the delimiter keeps citation-js's
  // single braces.  Double-bracing everything would be a different escaping
  // from the one citation-js emits, and would make every list value literal.
  assert.equal(
    fieldLine(bib, 'fidelityappend', 'location'),
    '\tlocation = {Cambridge},',
    'a list carrier without the delimiter keeps its single braces'
  );
});
