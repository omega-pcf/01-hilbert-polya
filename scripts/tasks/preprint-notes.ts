#!/usr/bin/env tsx
/**
 * The preprint version printed in the self-citation note of `citation.csl.json`.
 *
 * The paper is cited by its siblings while it is still a preprint, and a
 * citation of "the preprint" that does not name the version read is a claim
 * with no referent: the record at `concept-DOI` moves with every deposit.  So
 * the note carries `Preprint, version X`, and X is the version of record —
 * `package.json.version`, the same number the paper prints on page 1 and the
 * tag carries.  Nothing here is typed twice: the note follows the release.
 *
 * WHICH RECORD GETS THE NOTE.  Only the entry that *is* this repository's own
 * paper: the one whose `DOI` equals `package.json`'s `metadata.doi` (the
 * concept DOI).  The DOI is the whole test — a record that carries this
 * repository's concept DOI *is* this repository's paper, whatever its citation
 * key happens to be called today.  A sibling's record (`CW6`, `F1`,
 * `gonzalez26cw`, …) is a citation of another paper at another version, and
 * stamping this repository's number on it would be a fabricated version —
 * exactly the defect this file exists to prevent.  Those entries keep the note
 * they carry.
 *
 * `SELF_CITATION_KEYS` is a fallback for a repository that is not deposited
 * yet (`package.json` carries no `metadata.doi`): there an entry with no DOI of
 * its own whose key is in the list is taken as the paper's own record.  The
 * list is never consulted once the concept DOI exists, so renaming a citation
 * alias can never silently stop the note from being written.
 *
 * Idempotent by construction: the desired note is a pure function of (note
 * minus any trailing version clause, version), so f(f(x)) = f(x) and a second
 * run writes nothing.  Deterministic: no Date, no network, no locale; the
 * array is re-serialised with JSON.stringify(…, null, 2) + "\n", which
 * reproduces the committed bytes exactly when nothing changed.
 *
 * Modes:
 *   (default)  rewrite the notes that carry a stale version
 *   --check    write nothing; exit 1 when the file is out of sync
 *
 * Usage: tsx scripts/tasks/preprint-notes.ts [--check] [<dir>]
 *        (<dir> holds citation.csl.json and package.json; default ".")
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

/**
 * The family's canonical citation keys, as a FALLBACK only: consulted when this
 * repository has no concept DOI yet (see the header).  A stale entry here
 * cannot stop a deposited repository from writing its note, because the DOI
 * test comes first; keep it aligned with `references/naming-and-census.md`.
 */
export const SELF_CITATION_KEYS = [
  'gonzalez25hp',
  'gonzalez26oddzeta',
  'gonzalez26cw',
  'gonzalez26mersenne',
  'gonzalez26ds',
  'gonzalez26presentacion',
  'gonzalez26representacion',
] as const;

/** The conventional CSL export of a repository; absence of it is a skip. */
export const DEFAULT_CSL = 'citation.csl.json';

const CLEAN_VERSION = /^\d+\.\d+\.\d+$/;

/** `Preprint, version 1.2.3`, optionally closing a sentence. */
const VERSION_CLAUSE = /(?:^|\s)Preprint, version \d+\.\d+\.\d+\.?\s*$/;

interface CslItem {
  id?: string;
  'citation-key'?: string;
  DOI?: string;
  note?: string;
  [key: string]: unknown;
}

/** A DOI compares case-insensitively; the surrounding space never matters. */
function normalizeDoi(doi: unknown): string | undefined {
  return typeof doi === 'string' && doi.trim() !== '' ? doi.trim().toLowerCase() : undefined;
}

/**
 * Whether `item` is this repository's own paper — the only record allowed to
 * carry this repository's version.
 *
 * With a concept DOI the DOI decides, key or no key.  Without one (a paper not
 * yet deposited) the key list is the evidence, and only for an entry that
 * carries no DOI at all: an entry with somebody else's DOI is a sibling.
 */
export function isOwnRecord(item: CslItem, key: string, ownDoi: string | undefined): boolean {
  const doi = normalizeDoi(item.DOI);
  if (ownDoi !== undefined) return doi === ownDoi;
  return doi === undefined && (SELF_CITATION_KEYS as readonly string[]).includes(key);
}

/**
 * `note` carrying the clause for `version`, with the rest of the note intact.
 *
 * The clause is appended, never prepended, so a note that already explains
 * itself (`Concept DOI; this-version 10.5281/…`) keeps its sentence order and
 * the version reads as the closing statement.  An empty note is the clause
 * alone.
 */
export function withVersion(note: string | undefined, version: string): string {
  const clause = `Preprint, version ${version}`;
  const prose = (note ?? '').replace(VERSION_CLAUSE, '').trim();
  if (!prose) return clause;
  // Close the sentence the note was already in: a period unless it has one.
  return `${prose}${/[.!?]$/.test(prose) ? ' ' : '. '}${clause}`;
}

interface Plan {
  changed: number;
  total: number;
  skipped: string[];
}

function main(argv: string[]): number {
  const check = argv.includes('--check');
  const explicitRoot = argv.find((arg) => !arg.startsWith('--'));
  const root = explicitRoot ?? '.';
  const cslPath = join(root, DEFAULT_CSL);
  const pkgPath = join(root, 'package.json');

  // A repository of the family may carry no CSL export at all — a paper not yet
  // deposited has no `citation.csl.json` — and its absence is not a defect: the
  // gate skips with a message so `validate` and the release hooks run unchanged
  // there. An explicitly named directory stays an error when the file is
  // missing, because there the caller asked for that very file.
  if (!existsSync(cslPath)) {
    if (explicitRoot === undefined) {
      console.log(`[preprint-notes] no ${DEFAULT_CSL} in this repository — preprint notes skipped`);
      return 0;
    }
    console.error(`[preprint-notes] missing source: ${cslPath}`);
    return 1;
  }

  if (!existsSync(pkgPath)) {
    console.error(`[preprint-notes] missing ${pkgPath}`);
    return 1;
  }

  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
    version?: string;
    metadata?: { doi?: string };
  };
  const version = pkg.version;
  if (typeof version !== 'string' || !CLEAN_VERSION.test(version)) {
    console.error(`[preprint-notes] package.json version must be a clean X.Y.Z, got ${String(version)}`);
    return 1;
  }
  const ownDoi = normalizeDoi(pkg.metadata?.doi);

  const source = readFileSync(cslPath, 'utf8');
  const items = JSON.parse(source) as CslItem[];
  const plan: Plan = { changed: 0, total: 0, skipped: [] };

  for (const item of items) {
    const key = item.id ?? item['citation-key'];
    if (!key) continue;
    // A record worth looking at names one of ours, or carries our concept DOI.
    const listed = (SELF_CITATION_KEYS as readonly string[]).includes(key);
    const carriesOwnDoi = ownDoi !== undefined && normalizeDoi(item.DOI) === ownDoi;
    if (!listed && !carriesOwnDoi) continue;
    plan.total += 1;

    if (!isOwnRecord(item, key, ownDoi)) {
      plan.skipped.push(key);
      continue;
    }

    const note = withVersion(item.note, version);
    if (item.note !== note) {
      item.note = note;
      plan.changed += 1;
    }
  }

  const rendered = `${JSON.stringify(items, null, 2)}\n`;
  const stale = rendered !== source;

  if (check) {
    if (stale) {
      console.error(
        `[preprint-notes] ${cslPath} is out of sync with package.json's version ${version}. ` +
          `Run \`pnpm run preprint-notes\`.`
      );
      return 1;
    }
    console.log(`[preprint-notes] ${cslPath}: up to date (version ${version}).`);
    return 0;
  }

  if (stale) {
    writeFileSync(cslPath, rendered);
    console.log(
      `  ✓ ${cslPath} notes set to "Preprint, version ${version}" (${plan.changed} record(s); ` +
        `${plan.skipped.length} sibling record(s) left untouched).`
    );
  } else {
    console.log(`  ✓ ${cslPath} notes already state version ${version}.`);
  }
  return 0;
}

const invokedDirectly = process.argv[1] !== undefined && process.argv[1].endsWith('preprint-notes.ts');
if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}