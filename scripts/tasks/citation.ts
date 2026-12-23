import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'fs';
import { stringify as stringifyYaml } from 'yaml';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
// @ts-ignore
import { Cite, plugins } from '@citation-js/core';
import '@citation-js/plugin-csl';
import '@citation-js/plugin-cff';
import '@citation-js/plugin-bibtex';
import '@citation-js/plugin-zenodo';
import { CslSchemaValidator, formatFinding } from './csl-validate.js';
import { cleanBuildIntermediates } from './cleanup.js';
import { createRequire } from 'node:module';
import type { CslItem } from '@citestyle/types';
import type {
  CitationFileFormat,
  License,
  PackageMetadata,
  Reference,
  ZenodoDepositionMetadata
} from '../types.js';

/** 
 * Configuration Constants 
 */
const PATHS = {
  CSL: 'citation.csl.json',
  CFF: 'CITATION.cff',
  ZENODO: '.zenodo.json',
  BIB: 'src/bibliography.bib',
  /** Per-artifact emission of a DECLARED multi-artifact repository (spec §2b). */
  BIB_DIR: 'src/bibliography',
  CFF_SCHEMA: 'scripts/schemas/cff-schema.json',
  ZENODO_SCHEMA: 'scripts/schemas/zenodo-schema.json',
  CSL_SCHEMA: 'scripts/schemas/csl-data.json',
  PACKAGE_METADATA_SCHEMA: 'scripts/schemas/package-metadata.schema.json',
  BUILD: 'build'
};

/**
 * CITATION.cff root constants (SPEC-006 §4.3).
 *
 * `type` stays `software`: the CFF 1.2 root enum admits only `software` and
 * `dataset` (vendored cff-schema.json), so `type: preprint` is not expressable
 * — the work's preprint identity travels in .zenodo.json via
 * `metadata.resourceType` (SPEC-006 §10.1 records the schema-forced
 * divergence) and, since R1 (DEC-002 Q5), in the root's `preferred-citation`
 * block, whose `reference.type` enum DOES admit `article` — the CFF spelling
 * of a preprint, and the only escape GitHub's "Cite this repository" has from
 * rendering `[Computer software]` / `@software`.  `cff-version` is format
 * boilerplate no repo of the family customizes; `message` is worded per the
 * 2026-12-19 operator ruling ("mejore cff message") — see CFF_MESSAGE.
 */
const CFF_VERSION = '1.2.0';

/**
 * `message` (operator ruling 2026-12-19, "mejore cff message").
 *
 * The string sits where GitHub prints "Cite this repository" and where a
 * human reads how to cite, so it serves BOTH audiences: the manuscript is
 * cited through the root's `preferred-citation` block (R1 / DEC-002 Q5), and
 * this file's own metadata stays the fallback for the software itself — it
 * must never read as a claim that the paper is software.
 */
const CFF_MESSAGE =
  'For the manuscript, cite the preferred-citation entry below; for this software, cite the metadata in this file.';
const CFF_TYPE = 'software' as const;

/**
 * `preferred-citation`'s type (R1 / DEC-002 Q5): `article`, never
 * `preprint` — `preprint` is absent from the reference enum of the vendored
 * cff-schema.json, and `article` is the same mapping CSL 1.0.2 Appendix III
 * prescribes for a work posted to a repository (family rule 1b).
 */
const PREFERRED_CITATION_TYPE = 'article' as const;

/**
 * Canonical `metadata.resourceType` → Zenodo's vocabulary (SPEC-006 §10.1).
 *
 * The map lives with the Zenodo adapter because the target vocabulary is
 * Zenodo's, not the raw file's.  Extending `resourceType` is a deliberate
 * two-file edit — schema enum plus this map — never an accident: the family
 * flip-flopped the Zenodo type in three same-day commits on 2026-07-28/29
 * (`upload_type: software` → invalid `publication_type` → `publication/preprint`)
 * because the pairing lived unvalidated in code.
 */
const ZENODO_RESOURCE_TYPES: Record<
  PackageMetadata['resourceType'],
  {
    upload_type: ZenodoDepositionMetadata['upload_type'];
    publication_type?: ZenodoDepositionMetadata['publication_type'];
  }
> = {
  preprint: { upload_type: 'publication', publication_type: 'preprint' }
};

/** package.json as the build reads it — the raw home of work identity (SPEC-006 §4.1). */
interface PackageJson {
  description: string;
  keywords: [string, ...string[]];
  license: License;
  repository: { url: string };
  metadata: PackageMetadata;
  /** The declaration (spec §2); absent ⇒ the transition default (spec §5). */
  artifacts?: ArtifactConfig[];
}

/**
 * The per-artifact identity triple — STRUCTURAL TWIN of the generated
 * `identity` of `scripts/types.ts` (package-artifacts.schema.json): this
 * artifact's own language, title and abstract as its manuscript prints
 * them. Optional and additive: the top-level `description` / `keywords` /
 * `metadata.abstract` / `metadata.language` stay THE canonical work
 * identity the deposit renders (RUL-001 P3).
 */
interface ArtifactIdentity {
  language: string;
  title: string;
  abstract: string;
}

/**
 * One entry of package.json's top-level `artifacts` array (multi-artifact
 * build spec §2): stable id, root-relative tex source, output stem, the
 * verbatim `\keywords{...}` body this artifact prints, the optional
 * per-artifact `identity` triple (own language/title/abstract — IDENT-001
 * §4, ratified RUL-001 P3), optional figures.
 *
 * This is the STRUCTURAL TWIN of the generated `ArtifactConfig` of
 * `scripts/types.ts`.  `scripts/tasks/citation.ts` is a family file: it must
 * type-check in every repository of the family, and a repository that has not
 * received `scripts/schemas/package-artifacts.schema.json` (hence
 * `generate:types`) has no generated copy to import.  Field for field it is
 * the same contract; only the generated one may carry the schema's prose.
 */
interface ArtifactConfig {
  id: string;
  source: string;
  output: string;
  keywordsPrinted: string;
  identity?: ArtifactIdentity;
  figures?: string[];
}

/**
 * The artifact declaration THIS repository renders (spec §2), resolved the
 * way `scripts/utils/artifacts.ts` resolves it wherever that module exists.
 *
 * The shared resolver is loaded at RUNTIME instead of imported: this file is
 * a family file, and a static import of `../utils/artifacts.js` would fail
 * `tsc` in every repository that has not received that module yet — while a
 * copy of the resolver here would let the two implementations drift apart.
 * With the module present the family's single resolver runs (declarations
 * validated, spec §5 default included); without it the declaration is read
 * directly and the default is what its absence means: ONE artifact, so the
 * single store is the whole emission.
 *
 * Returns `undefined` for the transition default (spec §5) — no array, one
 * artifact, `main.tex` — so the caller needs no fabricated default object.
 */
function resolveCitationArtifacts(pkg: PackageJson): ArtifactConfig[] | undefined {
  if (existsSync(new URL('../utils/artifacts.ts', import.meta.url))) {
    const require = createRequire(import.meta.url);
    const { resolveArtifacts } = require('../utils/artifacts.js') as {
      resolveArtifacts: (pkg: PackageJson) => ArtifactConfig[];
    };
    return resolveArtifacts(pkg);
  }
  return pkg.artifacts && pkg.artifacts.length > 0 ? pkg.artifacts : undefined;
}

/**
 * The citation keys ONE artifact source cites, in first-appearance order
 * (multi-artifact build spec §2b: the cited-key scan that decides which
 * records of the single store belong to this artifact's generated `.bib`).
 *
 * The scan is comment-stripped and brace-aware: `\cite[§\ref{B-x}]{key}`
 * carries a braced optional argument before the key list, and `\citeotro` —
 * the cross-document macro — is NOT a citation call (its expansion's key sits
 * in the macro definition itself, where this scan picks it up like any other
 * `\cite`).
 */
export function citedKeys(tex: string): Set<string> {
  const text = tex.replace(/(^|[^\\])%/gm, '$1');
  const keys = new Set<string>();
  for (const match of text.matchAll(/\\cite(?![a-zA-Z])/g)) {
    let i = match.index! + match[0].length;
    while (/\s/.test(text.charAt(i))) i += 1;
    while (text.charAt(i) === '[') {
      // Optional argument(s), brace-aware so `[\S\ref{B-1}]` is one unit.
      let brackets = 0;
      let braces = 0;
      for (; i < text.length; i += 1) {
        const ch = text.charAt(i);
        if (ch === '{') braces += 1;
        else if (ch === '}') braces -= 1;
        else if (braces === 0 && ch === '[') brackets += 1;
        else if (braces === 0 && ch === ']') {
          brackets -= 1;
          if (brackets === 0) {
            i += 1;
            break;
          }
        }
      }
      while (/\s/.test(text.charAt(i))) i += 1;
    }
    if (text.charAt(i) !== '{') continue;
    const start = i + 1;
    let depth = 0;
    for (; i < text.length; i += 1) {
      const ch = text.charAt(i);
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    for (const key of text.slice(start, i).split(',')) {
      const trimmed = key.trim();
      if (trimmed !== '') keys.add(trimmed);
    }
  }
  return keys;
}

/**
 * The in-memory release record (SPEC-006 §4.4): assembled ONLY from the two
 * raw files (`package.json` + `citation.csl.json`), never from another derived
 * artifact.  Every derived artifact — CITATION.cff, .zenodo.json,
 * src/bibliography.bib — and every future deposit payload renders from this
 * object; no adapter reads another adapter's output.
 */
export interface ReleaseMetadata {
  version: string;
  dateReleased: string;
  title: string;
  abstract: string;
  keywords: [string, ...string[]];
  doi?: string;
  license: License;
  repositoryCode: string;
  authors: PackageMetadata['authors'];
  identifiers?: PackageMetadata['identifiers'];
  language: string;
  resourceType: PackageMetadata['resourceType'];
  accessRight: PackageMetadata['accessRight'];
  zenodoDescription?: string;
  references: NonNullable<CitationFileFormat['references']>;
  csl: CslItem[];
}

/**
 * Free-text payload fidelity (verbatim root fix) — see `renderBiblatex`.
 *
 * citation-js's escaper (`@citation-js/plugin-bibtex` output/value.js)
 * normalizes NFKD and then maps every remaining codepoint through its own
 * tables, DELETING whatever falls outside them (`escapeCharacter` ends in
 * `return ''`) and letting NFKD fold subscripts to digits and double-struck
 * letters to ASCII.  These helpers re-source payload text from the CSL
 * record instead, performing only payload-preserving transformations.
 */

/** Characters biblatex/LaTeX must see escaped — citation-js's own spellings. */
const FREE_TEXT_ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\textbraceleft{}',
  '}': '\\textbraceright{}',
  '$': '\\textdollar{}',
  '&': '\\&',
  '%': '\\%',
  '#': '\\#',
  '_': '\\textunderscore{}',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}'
};

/**
 * Combining marks -> LaTeX accent command, in citation-js's exact spelling
 * (`{\' e}`: command, space, base) so a legitimate accent conversion stays
 * byte-identical to what the formatter has always emitted.
 */
const ACCENT_MARKS: Record<string, string> = {
  '̀': '`',
  '́': "'",
  '̂': '^',
  '̃': '~',
  '̄': '=',
  '̆': 'u',
  '̇': '.',
  '̈': '"',
  '̊': 'r',
  '̋': 'H',
  '̌': 'v',
  '̲': 'b',
  '̣': 'd',
  '̧': 'c',
  '̨': 'k',
  '͡': 't',
  '̦': 'textcommabelow'
};

/** Rich-text markup -> LaTeX, the mapping citation-js's formatter applies. */
const RICH_TEXT_TAGS: Record<string, string> = {
  i: '\\textit{',
  b: '\\textbf{',
  sc: '\\textsc{',
  sup: '\\textsuperscript{',
  sub: '\\textsubscript{',
  'span style="font-variant:small-caps;"': '\\textsc{',
  'span class="nocase"': '{'
};

/** Encode one markup-free run of text: escapes, accent sequences, else verbatim. */
function encodeFreeTextToken(token: string): string {
  let out = '';
  let pending: string | null = null;
  const flush = (): void => {
    if (pending !== null) {
      out += pending;
      pending = null;
    }
  };
  // Canonical decomposition only: precomposed accents split into base +
  // combining mark so the mark can be wrapped in its LaTeX command, while
  // compatibility folds (₁, 𝔽, …, ﬁ) are left alone — those must survive.
  for (const ch of token.normalize('NFD')) {
    const escape = FREE_TEXT_ESCAPES[ch];
    if (escape !== undefined) {
      flush();
      out += escape;
      continue;
    }
    const mark = ACCENT_MARKS[ch];
    if (mark !== undefined && pending !== null) {
      // citation-js wraps successively: each new mark becomes the outer
      // command around what came before it, spelled `\cmd base` inside
      // braces — `{\' e}`.
      pending = `{\\${mark} ${pending}}`;
      continue;
    }
    flush();
    pending = ch;
  }
  flush();
  return out;
}

/**
 * Encode a CSL free-text payload value as a biblatex field value.
 *
 * Transforms (all payload-preserving, all citation-js's own spellings):
 *   - rich-text markup (`<sup>` from sanitizeCsl, `<i>` …) -> LaTeX;
 *   - LaTeX specials -> escaped;
 *   - accented letters -> `{\' e}`-style sequences;
 *   - case-protection braces on title-typed fields (citation-js's
 *     `formatTitle` regex, byte-identical);
 * everything else — `∞`, subscripts, Greek, dashes, quotes, CJK — passes
 * through as the raw codepoints the record carries.
 */
export function encodeBiblatexFreeText(value: string, titleCase: boolean): string {
  // Same token split citation-js's formatRichText uses: text / tag / text …
  const tokens = String(value).split(/<(\/?(?:i|b|sc|sup|sub|span)|span .*?)>/g);
  const closing: string[] = [];
  const encoded = tokens
    .map((token, index) => {
      if (index % 2 === 0) return encodeFreeTextToken(token);
      if (token in RICH_TEXT_TAGS) {
        closing.push('/' + token.split(' ')[0]);
        return RICH_TEXT_TAGS[token];
      }
      if (token === closing[closing.length - 1]) {
        closing.pop();
        return '}';
      }
      return '';
    })
    .join('');
  if (!titleCase) return encoded;
  // Case-protection braces: citation-js's `formatTitle` regex, byte-identical
  // — colon-separated segments, each word carrying an uppercase letter gets
  // braced, the segment's first position excepted by the regex's own shape.
  return encoded
    .split(/(:\s*)/)
    .map((part, i) =>
      i % 2 ? part : part.replace(/([^\\])\b([a-z]*[A-Z].*?)\b/g, '$1{$2}')
    )
    .join('');
}

/**
 * biblatex free-text groups: one CSL source field, the biblatex carriers it
 * may be rendered into (the empirical CSL -> biblatex mapping across the
 * family), and — only where citation-js is known to omit the carrier
 * entirely for some entry type — the carrier to APPEND when no carrier of
 * the group is present.  A group without an append fallback rewrites the
 * carriers that exist and adds nothing: citation-js always emits at least
 * one of them when the source field exists (measured across the family),
 * and a carrier it chose NOT to emit for a type is left alone rather than
 * forced into a field the entry type may not carry.
 *
 * `titleCase` marks title-typed carriers, which receive biblatex
 * case-protection braces (citation-js's fieldTypes value type).
 */
interface FreeTextGroup {
  csl: string;
  carriers: Array<{ bib: string; titleCase: boolean }>;
  append?: string;
}

const FREE_TEXT_GROUPS: FreeTextGroup[] = [
  { csl: 'title', carriers: [{ bib: 'title', titleCase: true }] },
  {
    csl: 'container-title',
    carriers: [
      { bib: 'booktitle', titleCase: true },
      { bib: 'journaltitle', titleCase: false },
      { bib: 'eventtitle', titleCase: true }
    ]
  },
  {
    csl: 'container-title-short',
    carriers: [{ bib: 'shortjournal', titleCase: false }],
    append: 'shortjournal'
  },
  { csl: 'title-short', carriers: [{ bib: 'shorttitle', titleCase: true }] },
  {
    csl: 'publisher',
    carriers: [
      { bib: 'publisher', titleCase: false },
      { bib: 'institution', titleCase: false },
      { bib: 'school', titleCase: false },
      { bib: 'organization', titleCase: false },
      { bib: 'howpublished', titleCase: false }
    ]
  },
  { csl: 'publisher-place', carriers: [{ bib: 'location', titleCase: false }] },
  { csl: 'event-title', carriers: [{ bib: 'eventtitle', titleCase: true }] },
  { csl: 'event-place', carriers: [{ bib: 'eventlocation', titleCase: false }] },
  { csl: 'abstract', carriers: [{ bib: 'abstract', titleCase: false }] },
  {
    csl: 'note',
    carriers: [
      { bib: 'note', titleCase: false },
      { bib: 'annote', titleCase: false }
    ]
  },
  { csl: 'collection-title', carriers: [{ bib: 'series', titleCase: true }] },
  { csl: 'edition', carriers: [{ bib: 'edition', titleCase: false }] },
  {
    csl: 'genre',
    carriers: [
      { bib: 'entrysubtype', titleCase: false },
      { bib: 'type', titleCase: true }
    ]
  },
  { csl: 'status', carriers: [{ bib: 'pubstate', titleCase: false }] },
  { csl: 'medium', carriers: [{ bib: 'medium', titleCase: false }], append: 'medium' }
];

/**
 * biblatex LITERAL-LIST carriers — citation-js's own `fieldTypes` table marks
 * them `["list", "literal"]` (`language` is `["list","key"]`, `address` is the
 * BibTeX-spelling twin of `location`), whose list delimiter is ` and `.
 *
 * biblatex parses such a field as an AND-separated list, so a value that
 * CONTAINS ` and ` must keep the protective brace group citation-js wraps it
 * in: `location = {{Berkeley and Los Angeles}}`.  Re-sourcing the field as
 * `location = {Berkeley and Los Angeles}` (the single-brace form) drops that
 * group, biber re-parses `and` as the localized list separator, and
 * babel-spanish prints `Berkeley y Los Angeles` — corruption already visible
 * in 11-ledger's committed PDF entry [94].
 *
 * `language` is list-typed too but is not a carrier of FREE_TEXT_GROUPS, so
 * nothing re-sources it; it is listed here only as the rest of the table.
 */
const LITERAL_LIST_CARRIERS = new Set([
  'publisher',
  'institution',
  'school',
  'organization',
  'location',
  'address',
  'language'
]);

/** citation-js's `listDelimiters.list` — the delimiter a list carrier splits on. */
const LITERAL_LIST_DELIMITER = ' and ';

/**
 * The braced VALUE BODY of one re-sourced carrier, in citation-js's own
 * shape: for a literal-list carrier whose value contains the list delimiter,
 * citation-js's `formatList` wraps the value in an extra brace group
 * (`field = {{…}}`); every other carrier is written bare (`field = {…}`).
 * Reproducing that rule — rather than inventing an escaping — is what keeps
 * the re-sourced value parsing the way citation-js's own emission did.
 */
function biblatexValueBody(carrier: string, encoded: string): string {
  if (LITERAL_LIST_CARRIERS.has(carrier) && encoded.includes(LITERAL_LIST_DELIMITER)) {
    return `{${encoded}}`;
  }
  return encoded;
}

/**
 * Replace one `field = {…}` value inside an entry, or null when the entry
 * carries no such field.  Values are citation-js's own braced, single-line
 * form, so a depth scan finds the closing brace exactly.
 */
function replaceFieldValue(entry: string, field: string, newValue: string): string | null {
  const marker = `\n\t${field} = {`;
  const at = entry.indexOf(marker);
  if (at < 0) return null;
  let depth = 1;
  let i = at + marker.length;
  while (i < entry.length && depth > 0) {
    const ch = entry[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    i += 1;
  }
  if (depth !== 0) return null;
  const valueStart = at + marker.length;
  return entry.slice(0, valueStart) + newValue + entry.slice(i - 1);
}

/**
 * Re-source every free-text payload carrier of one entry from its CSL
 * record.  Each group rewrites the carriers the entry carries; a group
 * with an explicit append fallback (shortjournal, medium) adds its carrier
 * when citation-js emitted none for this entry type, so a payload field
 * the record carries can never be silently absent from the .bib.
 */
function rewriteEntryFreeText(entry: string, item: CslItem): string {
  const record = item as unknown as Record<string, unknown>;
  let out = entry;
  for (const group of FREE_TEXT_GROUPS) {
    const source = group.csl in record && typeof record[group.csl] === 'string'
      && (record[group.csl] as string).length > 0
      ? (record[group.csl] as string)
      : undefined;
    if (source === undefined) continue;
    let rewritten = false;
    for (const carrier of group.carriers) {
      const encoded = biblatexValueBody(
        carrier.bib,
        encodeBiblatexFreeText(source, carrier.titleCase)
      );
      const replaced = replaceFieldValue(out, carrier.bib, encoded);
      if (replaced !== null) {
        out = replaced;
        rewritten = true;
      }
    }
    // A carrier citation-js never emits for this entry type (shortjournal
    // on a conference, medium anywhere) is appended only when the group
    // declares that fallback — keeping the entry's trailing newline intact.
    if (!rewritten && group.append !== undefined) {
      const carrier = group.carriers.find(c => c.bib === group.append);
      if (carrier !== undefined && /\n\}\s*$/.test(out)) {
        const encoded = biblatexValueBody(
          carrier.bib,
          encodeBiblatexFreeText(source, carrier.titleCase)
        );
        out = out.replace(/(\n\})(\s*)$/, `\n\t${carrier.bib} = {${encoded}},$1$2`);
      }
    }
  }
  return out;
}

/**
 * Validation Engine
 */
class ValidationEngine {
  private ajv = new Ajv({ allErrors: true, strict: false });
  private validators: Map<string, ValidateFunction> = new Map();

  private csl = new CslSchemaValidator(PATHS.CSL_SCHEMA);

  constructor() {
    (addFormats as any)(this.ajv);
  }

  /**
   * Validates the CSL input against the vendored v1.0.2 schema.
   *
   * `enum` / `additionalProperties` failures throw (a foreign type or field
   * is the defect this gate exists for); the rest are reported as warnings
   * because citation-js will still consume the item.
   */
  public validateCsl(data: unknown): void {
    const report = this.csl.check(data);
    for (const warning of report.warnings) {
      console.warn(`  ! citation.csl.json ${formatFinding(warning)}`);
    }
    if (report.errors.length > 0) {
      const details = report.errors.map(formatFinding).join('\n    ');
      throw new Error(`[citation.csl.json] CSL schema validation failed:\n    ${details}`);
    }
    console.log(`  ✓ citation.csl.json validated (${report.items} items).`);
  }

  public validate(data: unknown, schemaPath: string, label: string): void {
    if (!existsSync(schemaPath)) return;
    
    let validateFn = this.validators.get(schemaPath);
    if (!validateFn) {
      const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
      validateFn = this.ajv.compile(schema);
      if (validateFn) {
        this.validators.set(schemaPath, validateFn);
      }
    }

    if (!validateFn) {
      throw new Error(`Failed to compile schema: ${schemaPath}`);
    }

    if (!validateFn(data)) {
      const errors = this.ajv.errorsText(validateFn.errors, { separator: '\n    ' });
      throw new Error(`[${label}] Schema validation failed:\n    ${errors}`);
    }
    console.log(`  ✓ ${label} validated.`);
  }
}

/**
 * Metadata Orchestration leveraging citation-js
 */
export class MetadataPipeline {
  private validator = new ValidationEngine();

  public sync(version: string): void {
    // 1. Assemble the IR once from the two raw files (SPEC-006 §4.4). The
    //    raw-data gate and the CSL validation run inside `assemble`, BEFORE
    //    anything is deleted or written, so a malformed raw file fails under
    //    its own label (SPEC-006 §8.1) instead of surfacing later as a CFF or
    //    Zenodo error with the tree already purged.
    const ir = this.assemble(version);

    this.cleanup();
    console.log(`  Initiating standards-compliant metadata sync v${version}...`);

    // 2. Bibliography (handled by citation-js) — one record store, emitted
    //    per the declaration (spec §2b).
    this.syncBibliographies(ir.csl);

    // 3. Derived artifacts — each a pure render of the IR.
    this.writeCff(ir);
    this.writeZenodo(ir);
  }

  /**
   * Assemble the IR from the two raw files, writing nothing.
   *
   * This is the seam SPEC-006 §7 needs: the deposit module renders its
   * payloads from the same object `sync` renders CITATION.cff and
   * .zenodo.json from, so no adapter ever reads another adapter's output
   * (§4.4) and CI can deposit from a checkout with no LaTeX toolchain.
   */
  public assemble(version: string): ReleaseMetadata {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJson;
    this.validator.validate(pkg.metadata, PATHS.PACKAGE_METADATA_SCHEMA, 'package.json.metadata');
    const cslData = this.sanitizeCsl(this.loadCsl());
    return this.buildReleaseMetadata(pkg, cslData, version);
  }

  private cleanup(): void {
    console.log('  Purging rebuildable artifacts...');
    // The generated bibliography and Zenodo metadata are rebuilt from
    // citation.csl.json, so they are deleted whole.  CITATION.cff has been
    // fully derived since SPEC-006 D-4 as well, but it is overwritten in
    // place by writeCff — deleting it first would only widen the window in
    // which a failed sync leaves the tree without it.
    [PATHS.BIB, PATHS.ZENODO].forEach(path => {
      if (existsSync(path)) {
        rmSync(path, { recursive: true, force: true });
        console.log(`    - Deleted ${path}`);
      }
    });
    // The per-artifact bibliographies of a DECLARED repository are rebuilt
    // from the same single record store a moment later (spec §2b); the whole
    // directory goes first so a repository that no longer declares the array
    // (the spec §5 identity run) is left with exactly the `src/` layout the
    // default build has always had — no stale `<id>.bib` can enter its
    // source set and move the content-derived development id.
    if (existsSync(PATHS.BIB_DIR)) {
      rmSync(PATHS.BIB_DIR, { recursive: true, force: true });
      console.log(`    - Deleted ${PATHS.BIB_DIR}/`);
    }
    // `build/` loses its intermediates only: one of the versioned PDFs is a
    // TRACKED artifact, and wiping the whole directory before the render is
    // what used to leave the committed document missing after a failed build.
    cleanBuildIntermediates(PATHS.BUILD);
  }

  private loadCsl(): CslItem[] {
    if (!existsSync(PATHS.CSL)) throw new Error(`Missing source: ${PATHS.CSL}`);
    const items: CslItem[] = JSON.parse(readFileSync(PATHS.CSL, 'utf8'));
    this.validator.validateCsl(items);
    return items;
  }

  private sanitizeCsl(items: CslItem[]): CslItem[] {
    const supMap: Record<string, string> = {
      '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
      '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9'
    };
    
    const sanitize = (str: any): any => {
      if (typeof str !== 'string') return str;
      return str.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (match) => {
        const digits = match.split('').map(char => supMap[char] || char).join('');
        return `<sup>${digits}</sup>`;
      });
    };
    
    return items.map(item => {
      if (item.title) item.title = sanitize(item.title);
      if (item.note) item.note = sanitize(item.note);
      if (item.abstract) item.abstract = sanitize(item.abstract);
      return item;
    });
  }

  /**
   * The bibliography emission of ONE run (spec §2b): the single record store
   * always, plus — in a DECLARED multi-artifact repository — one generated
   * `.bib` per artifact holding exactly the records that artifact's source
   * cites.
   */
  private syncBibliographies(items: CslItem[]): void {
    // Generate BibLaTeX from CSL (not BibTeX, since we use biber backend).
    // The renderer itself lives in `renderBiblatex` below and is shared by
    // every emission, so the whole store and each per-artifact subset carry
    // the same field order, the same CSL-id key rewrite and the same
    // verbatim free-text payloads.
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJson;
    const artifacts = resolveCitationArtifacts(pkg);

    this.syncBibtex(items);

    // Transition default (spec §5): ONE artifact means today's single file at
    // today's path with today's bytes — and nothing else under `src/`, since
    // `cleanup` already removed any per-artifact directory.
    if (artifacts === undefined || artifacts.length === 1) return;

    // Declared repository (spec §2b): ONE generated bibliography per
    // artifact, holding exactly the records that artifact's own source cites.
    mkdirSync(PATHS.BIB_DIR, { recursive: true });
    for (const artifact of artifacts) {
      const cited = citedKeys(readFileSync(artifact.source, 'utf8'));
      const missing = [...cited].filter((key) => !items.some((item) => String(item.id) === key));
      if (missing.length > 0) {
        throw new Error(
          `${artifact.source} cites key(s) with no record in ${PATHS.CSL}: ${missing.join(', ')} — ` +
            `the artifact's bibliography would render them as undefined`
        );
      }
      const subset = items.filter((item) => cited.has(String(item.id)));
      const path = `${PATHS.BIB_DIR}/${artifact.id}.bib`;
      writeFileSync(path, this.renderBiblatex(subset));
      console.log(
        `  ✓ ${path} generated (${subset.length} of ${items.length} records — exactly what ${artifact.source} cites)`
      );
    }
  }

  /**
   * Render `citation.csl.json` records to a biblatex string.
   *
   * Two stages, deliberately separated (parse-don't-retype):
   *
   *   1. citation-js does everything it does correctly — entry type, the
   *      auto-key generation the positional rewrite below exists to repair,
   *      author/editor name formatting, dates, numeric fields;
   *   2. every free-text PAYLOAD field is then re-sourced VERBATIM from the
   *      CSL record through `encodeBiblatexFreeText`, because citation-js's
   *      value escaper silently destroys codepoints it has no table entry
   *      for (`∞` is deleted, `₁` is NFKD-folded to `1`, `𝔽` to `F`) while
   *      every gate stays green — silent corruption of the printed reference
   *      list.  The encoder performs only the transformations that preserve
   *      the payload: LaTeX special-character escaping, Unicode accent
   *      sequences (`é` -> `{\' e}`, citation-js's own spelling), the
   *      `<sup>`/`<sub>` markup sanitizeCsl produces, and biblatex
   *      case-protection braces on title-typed fields.  Everything else —
   *      any codepoint the CSL carries — reaches the .bib byte for byte.
   */
  public renderBiblatex(items: CslItem[]): string {
    // Generate BibLaTeX from CSL (not BibTeX, since we use biber backend).
    // BibLaTeX format produces native biblatex fields (journaltitle, date,
    // location) and entry types (@online, @report), and avoids the
    // howpublished=url duplication that the bibtex format introduces.
    const data = new Cite(items);
    let bib = data.format('biblatex');

    // Extract generated keys in order, then rewrite each one to its CSL id
    // BY POSITION. A global string replace collapses every occurrence onto
    // the first id when citation-js emits the same auto key twice (two works
    // by the same author in the same year opening with the same word), which
    // silently drops one reference from the .bib. Rewriting backwards from
    // the last match keeps the offsets of the earlier matches valid.
    const matches = [...bib.matchAll(/@\w+\{([^,]+)/g)];
    const last = Math.min(items.length, matches.length) - 1;
    for (let i = last; i >= 0; i--) {
      const m = matches[i];
      const autoKey = m[1];
      const cslId = items[i].id;
      if (autoKey && cslId && autoKey !== cslId && m.index !== undefined) {
        const start = m.index + m[0].length - autoKey.length;
        bib = bib.slice(0, start) + cslId + bib.slice(start + autoKey.length);
      }
    }

    // Re-source the free-text payload fields verbatim, entry by entry,
    // BACKWARDS so the offsets of not-yet-processed entries stay valid
    // (the same reasoning as the key rewrite above).
    const entries = [...bib.matchAll(/@\w+\{([^,]+)/g)];
    const elasts = Math.min(items.length, entries.length) - 1;
    for (let i = elasts; i >= 0; i--) {
      const start = entries[i].index;
      if (start === undefined) continue;
      const end = i + 1 < entries.length && entries[i + 1].index !== undefined
        ? entries[i + 1].index!
        : bib.length;
      const rewritten = rewriteEntryFreeText(bib.slice(start, end), items[i]);
      if (rewritten !== bib.slice(start, end)) {
        bib = bib.slice(0, start) + rewritten + bib.slice(end);
      }
    }

    return bib;
  }

  /**
   * The single record store: every record of `citation.csl.json`, rendered
   * by `renderBiblatex` above and written to the one family-wide path.
   * Every emission mode starts here — the default build writes only this, a
   * declared repository writes this plus one subset per artifact.
   */
  private syncBibtex(items: CslItem[]): void {
    const bib = this.renderBiblatex(items);
    writeFileSync(PATHS.BIB, bib);
    console.log(`  ✓ ${PATHS.BIB} generated (${items.length} records).`);
  }

  /**
   * Assemble the release IR from the two raw files only (SPEC-006 §4.4).
   *
   * Reads `package.json` (identity) and the sanitized CSL items
   * (references), runs citation-js once to shape the references into CFF
   * form, and returns the single object every derived artifact renders
   * from.  Nothing here reads CITATION.cff, .zenodo.json or any other
   * generated file — the read-modify-write cycle this replaces is gone.
   */
  private buildReleaseMetadata(pkg: PackageJson, items: CslItem[], version: string): ReleaseMetadata {
    // Map CSL items to CFF references using citation-js
    const data = new Cite(items);
    const cffRefData = data.format('cff', { type: 'object' }) as any;
    
    // Bug fix: citation-js treats the first CSL item as the CFF root,
    // discarding it from references. Detect and re-add it.
    const firstItem = items[0];
    const existingRefs = cffRefData.references || [];
    const firstRefId = firstItem?.id;
    const firstAlreadyPresent = existingRefs.some((r: any) => r.name === firstRefId);
    if (firstItem && !firstAlreadyPresent) {
      // Convert first CSL item to CFF reference format
      const authors = (firstItem.author || []).map((a: any) => {
        if (a.literal) return { name: a.literal };
        return { 'family-names': a.family, 'given-names': a.given };
      });
      const firstRef: any = {
        type: 'article',
        title: firstItem.title,
        authors,
        year: firstItem.issued?.['date-parts']?.[0]?.[0],
      };
      if (firstItem['container-title']) firstRef.journal = firstItem['container-title'];
      if (firstItem.volume) firstRef.volume = String(firstItem.volume);
      if (firstItem.issue) firstRef.issue = String(firstItem.issue);
      if (firstItem.page) firstRef.pages = firstItem.page;
      if (firstItem.DOI) firstRef.doi = firstItem.DOI;
      if (firstItem.URL) firstRef.url = firstItem.URL;
      existingRefs.unshift(firstRef);
    }
    
    // Normalize citation-js output to strict CFF 1.2.0
    const references = (cffRefData.references || []).map((ref: any) => {
      // 1. Fix date format (YYYY-MM-DD)
      const fixDate = (val: any) => {
        if (!val) return undefined;
        try {
          const d = new Date(val);
          return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : undefined;
        } catch { return undefined; }
      };
      if (ref['date-published']) ref['date-published'] = fixDate(ref['date-published']);
      if (ref['date-released']) ref['date-released'] = fixDate(ref['date-released']);
      if (ref['date-accessed']) ref['date-accessed'] = fixDate(ref['date-accessed']);

      // 2. Clean DOI formatting
      const cleanDoi = (val: string) => {
        if (!val) return val;
        return val.replace(/^https?:\/\/doi\.org\//, '').replace(/^doi:/, '').trim();
      };
      if (ref.doi) ref.doi = cleanDoi(ref.doi);

      // 3. Validate ISSN formatting
      if (ref.issn) {
        const firstIssn = ref.issn.split(/[,;]/)[0].trim();
        if (/^\d{4}-\d{3}[\dxX]$/.test(firstIssn)) ref.issn = firstIssn;
        else delete ref.issn;
      }

      // 4. Sanitize identifiers
      if (ref.identifiers) {
        ref.identifiers = ref.identifiers.filter((id: any) => {
          if (id.type === 'doi') id.value = cleanDoi(id.value);
          return ['doi', 'url', 'swh', 'isbn', 'issn', 'other'].includes(id.type);
        });
      }
      
      // 5. Normalize publisher metadata (ensure 2-letter ISO country codes)
      if (ref.publisher && ref.publisher.country && !/^[A-Z]{2}$/.test(ref.publisher.country)) {
        delete ref.publisher.country;
      }
      
      // 5b. Normalize institution metadata (same ISO country check)
      if (ref.institution && ref.institution.country && !/^[A-Z]{2}$/.test(ref.institution.country)) {
        delete ref.institution.country;
      }
      
      // 6. Normalize language codes (ensure 2-3 letter ISO codes)
      if (ref.languages) {
        ref.languages = ref.languages.filter((l: string) => /^[a-z]{2,3}$/.test(l));
        if (ref.languages.length === 0) delete ref.languages;
      }

      // 7. Deduplicate authors
      if (ref.authors) {
        const uniqueAuthors = new Map();
        ref.authors.forEach((a: any) => {
          const key = JSON.stringify(a);
          if (!uniqueAuthors.has(key)) uniqueAuthors.set(key, a);
        });
        ref.authors = Array.from(uniqueAuthors.values());
      }
      
      delete ref.month;
      return ref;
    });

    return {
      version,
      // DEC-002 Option A: the release date is a DECLARED value of the raw
      // file (package.json metadata.dateReleased, set once by the release
      // path), projected here — never computed.  A build on any later day
      // must reproduce the released record's date byte for byte; no Date
      // reads this value.
      dateReleased: pkg.metadata.dateReleased,
      title: pkg.description,
      abstract: pkg.metadata.abstract,
      keywords: pkg.keywords,
      doi: pkg.metadata.doi,
      license: pkg.license,
      repositoryCode: pkg.repository.url.replace(/\.git$/, '').replace(/\/$/, ''),
      authors: pkg.metadata.authors,
      identifiers: pkg.metadata.identifiers,
      language: pkg.metadata.language,
      resourceType: pkg.metadata.resourceType,
      accessRight: pkg.metadata.accessRight,
      zenodoDescription: pkg.metadata.zenodo_description,
      references,
      csl: items
    };
  }

  /**
   * Render the IR into CITATION.cff (SPEC-006 §4.3 — fully derived).
   *
   * Key order matches the historical hand-authored file so a regeneration is
   * byte-stable — `date-released` is now a projection of package.json too
   * (DEC-002), so nothing in the file depends on when the sync runs.  Written
   * only by this method: never
   * read back as an input, never hand-edited (cleanup.ts has classified it
   * as a generated release file since before SPEC-006).
   */
  private writeCff(ir: ReleaseMetadata): CitationFileFormat {
    const cff: CitationFileFormat = {
      'cff-version': CFF_VERSION,
      message: CFF_MESSAGE,
      title: ir.title,
      type: CFF_TYPE,
      version: ir.version,
      'date-released': ir.dateReleased,
      authors: ir.authors,
      'repository-code': ir.repositoryCode,
      license: ir.license,
      keywords: ir.keywords,
      ...(ir.identifiers ? { identifiers: ir.identifiers } : {}),
      abstract: ir.abstract,
      references: ir.references,
      ...(ir.doi ? { doi: ir.doi } : {}),
      // R1 (DEC-002 Q5): the preprint identity of the WORK, projected from
      // the same IR — root `type` stays `software` (schema-forced), but
      // GitHub reads this block instead, so its "Cite this repository"
      // offers `@article` on the paper rather than `[Computer software]`.
      // Title/authors/year are verbatim projections; the concept DOI is the
      // locator while one exists, the repository URL before the first
      // deposit.  Nothing here reaches .zenodo.json: the deposit payload is
      // rendered by writeZenodo below, unchanged by this block.
      'preferred-citation': {
        type: PREFERRED_CITATION_TYPE,
        title: ir.title,
        // A COPY of the author list, not the list itself: the YAML emitter
        // anchors any node object it sees twice, and an aliased
        // `authors: *a1` inside this block would be one parser quirk away
        // from a consumer that rejects it.  Fresh objects ⇒ plain YAML.
        // The tuple assertion keeps `Reference['authors']`' non-empty shape,
        // which `metadata.authors` already guarantees (schema minItems 1).
        authors: ir.authors.map(a => ({ ...a })) as Reference['authors'],
        year: Number(ir.dateReleased.slice(0, 4)),
        ...(ir.doi ? { doi: ir.doi } : { url: ir.repositoryCode })
      }
    };

    writeFileSync(PATHS.CFF, stringifyYaml(cff));
    this.validator.validate(cff, PATHS.CFF_SCHEMA, 'CITATION.cff');
    console.log(`  ✓ ${PATHS.CFF} generated from package.json + citation.csl.json.`);
    return cff;
  }

  /**
   * Render the IR into .zenodo.json — the committed input the official
   * webhook reads (SPEC-006 D-2: the Zenodo channel stays as it is).
   *
   * The resource-type pairing (upload_type/publication_type) comes from
   * ZENODO_RESOURCE_TYPES — never typed inline — so an unmapped canonical
   * value fails the build instead of the deposit.
   */
  private writeZenodo(ir: ReleaseMetadata): void {
    const zenodoType = ZENODO_RESOURCE_TYPES[ir.resourceType];

    // Generate references from the IR's sanitized CFF-form references to
    // avoid re-parsing slop
    const references = (ir.references || [])
      .map((ref: any) => {
        const authors = (ref.authors || [])
          .map((a: any) => `${a['family-names'] || a.name}${a['given-names'] ? ', ' + a['given-names'] : ''}`)
          .join('; ');
        
        const year = ref.year || ref['date-published']?.split('-')[0] || '';
        let refStr = `${authors} (${year}). ${ref.title}.`;
        
        // Add container info (journal, volume, issue, pages)
        let container = '';
        if (ref.journal) container += ` ${ref.journal}.`;
        else if (ref['conference-name']) container += ` ${ref['conference-name']}.`;
        else if (ref.publisher?.name) container += ` ${ref.publisher.name}.`;
        
        if (ref.volume) container += ` ${ref.volume}`;
        if (ref.issue) container += `(${ref.issue})`;
        
        const pages = ref.pages || (ref.start && ref.end ? `${ref.start}–${ref.end}` : ref.start || '');
        if (pages) container += `, ${pages}.`; else if (ref.volume || ref.issue) container += '.';

        refStr += container;

        // Add DOI (primary link)
        if (ref.doi) {
          const doiUrl = `https://doi.org/${ref.doi.replace(/^doi:/, '')}`;
          refStr += ` ${doiUrl}`;
        }

        // Add URL (only if not a duplicate of the DOI link)
        if (ref.url) {
          const cleanUrl = ref.url.replace(/^doi:/, '');
          const isDoiLink = cleanUrl.includes('doi.org/');
          if (!isDoiLink || !ref.doi) {
            if (!refStr.includes(cleanUrl)) {
              refStr += ` ${cleanUrl}`;
            }
          }
        }

        return refStr.replace(/\.\./g, '.').trim();
      })
      .sort((a, b) => a.localeCompare(b));

    const zenodo: ZenodoDepositionMetadata = {
      title: ir.title,
      description: ir.zenodoDescription || ir.abstract || ir.title,
      version: ir.version,
      publication_date: ir.dateReleased,
      creators: (ir.authors || []).map((a: any) => ({
        name: a.name || `${a['family-names']}, ${a['given-names'] || ''}`.trim().replace(/,$/, ''),
        affiliation: a.affiliation,
        orcid: a.orcid?.replace(/.*orcid.org\//, '')
      })),
      keywords: ir.keywords || [],
      upload_type: zenodoType.upload_type,
      ...(zenodoType.publication_type ? { publication_type: zenodoType.publication_type } : {}),
      access_right: ir.accessRight,
      license: Array.isArray(ir.license) ? (ir.license as any)[0] : (ir.license as string || 'cc-by-4.0'),
      language: ir.language,
      ...(ir.doi ? { doi: ir.doi } : {}),
      references: references
    };

    if (ir.repositoryCode) {
      zenodo.related_identifiers = [
        {
          identifier: ir.repositoryCode,
          relation: 'isSupplementTo',
          resource_type: 'software'
        }
      ];
    }

    // Add references with DOIs as related identifiers
    (ir.references || []).forEach((ref: any) => {
      if (ref.doi) {
        if (!zenodo.related_identifiers) zenodo.related_identifiers = [];
        
        // Map CFF resource types to Zenodo resource types
        let resourceType = 'publication';
        const type = ref.type?.toLowerCase();
        const typeMap: Record<string, string> = {
          'software': 'software',
          'dataset': 'dataset',
          'image': 'image',
          'video': 'video',
          'article': 'publication-article',
          'book': 'publication-book',
          'book-section': 'publication-section',
          'proceedings-article': 'publication-conferencepaper',
          'conference-paper': 'publication-conferencepaper',
          'report': 'publication',
          'thesis': 'publication-thesis',
          'manuscript': 'publication-preprint',
          'preprint': 'publication-preprint',
        };
        resourceType = typeMap[type] || 'publication';
        
        zenodo.related_identifiers.push({
          identifier: ref.doi,
          relation: 'cites',
          resource_type: resourceType as any
        });
      }
    });

    writeFileSync(PATHS.ZENODO, JSON.stringify(zenodo, null, 2) + '\n');
    this.validator.validate(zenodo, PATHS.ZENODO_SCHEMA, '.zenodo.json');
    console.log(`  ✓ ${PATHS.ZENODO} generated from the release metadata.`);
  }
}

/**
 * Entry Point
 */

/**
 * Assemble the release IR from the two raw files without writing anything
 * (SPEC-006 §4.4, §7). `pnpm run deposit` and the GitHub Action render every
 * mirror payload from this object, so a deposit needs no LaTeX toolchain and
 * never reads a derived artifact such as CITATION.cff or .zenodo.json.
 */
export function assembleReleaseMetadata(version: string): ReleaseMetadata {
  return new MetadataPipeline().assemble(version);
}

/**
 * Render records to a biblatex string without writing anything — the pure
 * seam the free-text fidelity gate (`scripts/tests/bibliography-fidelity
 * .test.ts`) exercises, mirroring `assembleReleaseMetadata`'s no-write rule.
 */
export function renderBiblatex(items: CslItem[]): string {
  return new MetadataPipeline().renderBiblatex(items);
}

export function syncCitationMetadata(version: string): void {
  try {
    const pipeline = new MetadataPipeline();
    pipeline.sync(version);
  } catch (error) {
    console.error(`  [Fatal] Sync failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
