/**
 * CSL-JSON validation against the vendored official schema.
 *
 * Schema: `citation-style-language/schema`, tag v1.0.2,
 * `schemas/input/csl-data.json` (draft-07). Provenance and sha256:
 * `scripts/schemas/README.md`.
 *
 * Severity policy (CSL-VALIDATION-001, section e):
 *   error   — `enum` and `additionalProperties`: a `type` outside the 45 CSL
 *             types, or a key CSL does not define. These are the two modes
 *             that actually occurred (`posted-content`, `article-number`,
 *             `series`), and they are exactly the ones citation-js degrades
 *             silently into `@unpublished` / a dropped field.
 *   warning — every other keyword (field types, formats). The item is still
 *             consumable, so the build proceeds; `--strict` promotes it.
 *
 * Every finding carries its JSON pointer into the array (`/12/type`), so the
 * message names the item by position, matching how the source is edited.
 */
import { existsSync, readFileSync } from 'fs';
import { pathToFileURL } from 'url';
import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';

export const CSL_SCHEMA = 'scripts/schemas/csl-data.json';

/** The conventional CSL export of a repository; absence of it is a skip. */
export const DEFAULT_CSL = 'citation.csl.json';

const FATAL_KEYWORDS = new Set(['enum', 'additionalProperties']);

/** Non-CSL keys seen in exports, with the CSL field that says the same thing. */
const FIELD_HINTS: Record<string, string> = {
  'article-number': 'CSL has no article numbers; use "page" (or "page-first")',
  'journal-issue': 'use "issue"',
  'journal-volume': 'use "volume"',
  'series': 'use "collection-title" for a book series',
  'short-title': 'use "title-short"',
  'publication-date': 'use "issued"',
  'publication-title': 'use "container-title"',
};

/** Work types from other vocabularies, with the CSL type that replaces them. */
const TYPE_HINTS: Record<string, string> = {
  'posted-content': 'Crossref work type, not CSL; use "article" (genre "preprint") or "manuscript"',
  'preprint': 'not a CSL type; use "article" with genre "preprint", or "manuscript"',
  'journal-article': 'use "article-journal"',
  'book-chapter': 'use "chapter"',
  'proceedings-article': 'use "paper-conference"',
  'dissertation': 'use "thesis"',
};

export interface CslFinding {
  severity: 'error' | 'warning';
  pointer: string;
  keyword: string;
  detail: string;
}

export interface CslReport {
  items: number;
  errors: CslFinding[];
  warnings: CslFinding[];
}

function valueAt(data: unknown, instancePath: string): unknown {
  if (!instancePath) return data;
  return instancePath
    .split('/')
    .slice(1)
    .map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((node, token) => {
      if (node === null || typeof node !== 'object') return undefined;
      return (node as Record<string, unknown>)[token];
    }, data);
}

function pointerOf(error: ErrorObject): string {
  const params = error.params as Record<string, unknown>;
  const named = params.additionalProperty ?? params.missingProperty;
  const base = error.instancePath;
  if (typeof named === 'string') return `${base}/${named}`;
  return base || '/';
}

function detailOf(error: ErrorObject, data: unknown): string {
  const params = error.params as Record<string, any>;
  switch (error.keyword) {
    case 'additionalProperties': {
      const field = String(params.additionalProperty);
      const hint = FIELD_HINTS[field];
      return `"${field}" is not a CSL field${hint ? ` (${hint})` : ''}`;
    }
    case 'enum': {
      const allowed: unknown[] = params.allowedValues ?? [];
      if (allowed.length > 10) {
        const value = valueAt(data, error.instancePath);
        const hint = typeof value === 'string' ? TYPE_HINTS[value] : undefined;
        return `"${String(value)}" is not one of the ${allowed.length} CSL types${hint ? ` — ${hint}` : ''}`;
      }
      return `must be one of ${allowed.map((value) => JSON.stringify(value)).join(', ')}`;
    }
    default:
      return error.message ?? error.keyword;
  }
}

export function formatFinding(finding: CslFinding): string {
  return `${finding.pointer} → ${finding.keyword}: ${finding.detail}`;
}

/**
 * Compiles the vendored schema once and classifies ajv's errors into the
 * error/warning split above. Throws when the schema itself is missing: the
 * file is vendored, so its absence is a broken checkout, not an option.
 */
export class CslSchemaValidator {
  private readonly ajv: Ajv;
  private compiled: ValidateFunction | null = null;

  constructor(private readonly schemaPath: string = CSL_SCHEMA) {
    this.ajv = new Ajv({ allErrors: true, strict: false });
    (addFormats as any)(this.ajv);
  }

  private compile(): ValidateFunction {
    if (!this.compiled) {
      if (!existsSync(this.schemaPath)) throw new Error(`Missing CSL schema: ${this.schemaPath}`);
      this.compiled = this.ajv.compile(JSON.parse(readFileSync(this.schemaPath, 'utf8')));
    }
    return this.compiled;
  }

  public check(data: unknown): CslReport {
    const validate = this.compile();
    const valid = validate(data);
    const report: CslReport = {
      items: Array.isArray(data) ? data.length : 0,
      errors: [],
      warnings: [],
    };
    if (valid) return report;

    for (const error of validate.errors ?? []) {
      const severity = FATAL_KEYWORDS.has(error.keyword) ? 'error' : 'warning';
      const finding: CslFinding = {
        severity,
        pointer: pointerOf(error),
        keyword: error.keyword,
        detail: detailOf(error, data),
      };
      (severity === 'error' ? report.errors : report.warnings).push(finding);
    }
    return report;
  }
}

function main(argv: string[]): number {
  const strict = argv.includes('--strict');
  const file = argv.find((arg) => !arg.startsWith('--')) ?? DEFAULT_CSL;

  // A repository of the family may carry no CSL export at all — a paper not yet
  // deposited has no `citation.csl.json` — and its absence is not a defect: the
  // gate skips with a message so `validate` and the release hooks (`before:init`
  // and `after:bump`) run unchanged there. An explicitly named path stays an
  // error when missing, because there the caller asked for that very file.
  if (!existsSync(file)) {
    if (file === DEFAULT_CSL) {
      console.log(`[csl] no ${DEFAULT_CSL} in this repository — CSL validation skipped`);
      return 0;
    }
    console.error(`[csl] missing source: ${file}`);
    return 1;
  }

  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`[csl] ${file} is not valid JSON: ${error instanceof Error ? error.message : error}`);
    return 1;
  }

  const report = new CslSchemaValidator().check(data);
  for (const finding of report.errors) console.error(`  ✗ ${formatFinding(finding)}`);
  for (const finding of report.warnings) console.warn(`  ! ${formatFinding(finding)}`);

  const promoted = strict && report.warnings.length > 0;
  const failed = report.errors.length > 0 || promoted;
  const summary = `${report.errors.length} error(s), ${report.warnings.length} warning(s)${promoted ? ' promoted by --strict' : ''}`;
  const line = `[csl] ${file}: ${report.items} items — ${summary}${failed ? ' → FAIL' : ' ✓'}`;
  (failed ? console.error : console.log)(line);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}