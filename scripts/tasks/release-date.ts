#!/usr/bin/env tsx
/**
 * The `after:bump` hook that writes `package.json` `metadata.dateReleased`
 * from the release's single stamp (DEC-002 Option A).
 *
 * `scripts/release.ts` computes ONE instant and exports it as
 * `SOURCE_DATE_EPOCH` (alongside `GIT_AUTHOR_DATE` / `GIT_COMMITTER_DATE`);
 * release-it inherits that environment and runs this hook inside `after:bump`,
 * before the render, so the build that follows projects the new date into
 * `CITATION.cff` `date-released` and `.zenodo.json` `publication_date`.  The
 * four places that must agree — SOURCE_DATE_EPOCH, GIT_AUTHOR_DATE,
 * GIT_COMMITTER_DATE and `metadata.dateReleased` — are therefore one instant.
 *
 * The write happens HERE and not in `release.ts` itself because release-it's
 * `git.requireCleanWorkingDir` gate runs before any hook of the release: a
 * tree `release.ts` dirtied before spawning release-it would be rejected
 * before the bump.  The date itself is still computed by `release.ts`
 * (`releaseDateUtc`), never locally — this file only transports it.
 *
 * UTC only (DEC-002): the value is the calendar date of the stamp read in
 * UTC.  No `Date.now()` fallback — a release launched without the stamp fails
 * loudly instead of re-releasing the previous date silently.
 *
 * Run by `.release-it.ts`: `pnpm exec tsx scripts/tasks/release-date.ts`.
 */
import { readFileSync, writeFileSync } from 'fs';
import { releaseDateUtc } from '../release.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function nextDateReleased(pkgJson: string, sourceDateEpoch: string | undefined): string {
  if (!sourceDateEpoch || !/^\d+$/.test(sourceDateEpoch)) {
    throw new Error(
      'SOURCE_DATE_EPOCH is missing or not an integer — the release stamp of ' +
        'scripts/release.ts must be in the environment, or metadata.dateReleased ' +
        'would silently keep the previous release date (DEC-002)'
    );
  }
  const date = releaseDateUtc(parseInt(sourceDateEpoch, 10));
  if (!DATE_RE.test(date)) {
    throw new Error(`cannot derive a YYYY-MM-DD release date from SOURCE_DATE_EPOCH=${sourceDateEpoch}`);
  }
  const parsed = JSON.parse(pkgJson) as { metadata?: { dateReleased?: unknown } };
  if (typeof parsed.metadata?.dateReleased !== 'string' || !DATE_RE.test(parsed.metadata.dateReleased)) {
    throw new Error('package.json metadata.dateReleased is missing or malformed (expected YYYY-MM-DD)');
  }
  return date;
}

export function reseedReleaseDateConstant(testSource: string, date: string): { source: string; changed: boolean } {
  const source = testSource.replace(/^(const DATE_RELEASED_DAY = ')[^']+(';)$/m, `$1${date}$2`);
  return { source, changed: source !== testSource };
}

function main(): number {
  const path = 'package.json';
  const pkgJson = readFileSync(path, 'utf8');
  const previous = (JSON.parse(pkgJson) as { metadata: { dateReleased: string } }).metadata.dateReleased;
  const date = nextDateReleased(pkgJson, process.env.SOURCE_DATE_EPOCH);
  if (date !== previous) {
    // Round-trip is byte-stable (the file is canonical 2-space JSON with one
    // trailing newline), so only the date field's bytes change.
    const parsed = JSON.parse(pkgJson) as { metadata: { dateReleased: string } };
    parsed.metadata.dateReleased = date;
    writeFileSync(path, `${JSON.stringify(parsed, null, 2)}\n`);
    console.log(`  ✓ ${path} metadata.dateReleased ${previous} → ${date} (UTC date of SOURCE_DATE_EPOCH).`);
  } else {
    console.log(`  ✓ ${path} metadata.dateReleased already ${date} (same-day release).`);
  }
  reseedTestConstant(date);
  return 0;
}

/**
 * Upsert `DATE_RELEASED_DAY` in the test that pins `metadata.dateReleased`, in
 * the same release commit that writes the date itself.  Without this the
 * constant is hand-reseeded (fd7ad7b, 9b63654) and `validate` goes red at
 * every release: the assertion compares a literal against a value the release
 * is about to move.  A repo whose test carries no such constant is reported,
 * not failed — the test file is per-repository and may restructure.
 */
function reseedTestConstant(date: string): void {
  const path = 'scripts/tests/release-dates.test.ts';
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch {
    return; // this repository carries no release-dates test
  }
  if (!/^(const DATE_RELEASED_DAY = ')[^']+(';)$/m.test(source)) {
    console.log(`  ⚠ ${path}: DATE_RELEASED_DAY not found — constant not reseeded.`);
    return;
  }
  const { source: next, changed } = reseedReleaseDateConstant(source, date);
  if (changed) {
    writeFileSync(path, next);
    console.log(`  ✓ ${path} DATE_RELEASED_DAY → ${date} (same commit as metadata.dateReleased).`);
  } else {
    console.log(`  ✓ ${path} DATE_RELEASED_DAY already ${date}.`);
  }
}

// Only when invoked directly (the release-it hook), not when a test imports
// `nextDateReleased`.
const invokedDirectly = process.argv[1] !== undefined && process.argv[1].endsWith('release-date.ts');
if (invokedDirectly) {
  try {
    process.exit(main());
  } catch (error) {
    process.stderr.write(`release-date: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
