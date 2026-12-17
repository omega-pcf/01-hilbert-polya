import { spawnSync } from 'child_process';

/**
 * The one keystroke that cuts a release, with a single timestamp for the
 * four places that must agree:
 *
 *   SOURCE_DATE_EPOCH   - what the render prints and stamps into the PDF;
 *   GIT_AUTHOR_DATE     - the author time of `chore: release vX.Y.Z`;
 *   GIT_COMMITTER_DATE  - its committer time (what `git log --format=%ct`
 *                         reports, and therefore what a rebuild derives);
 *   metadata.dateReleased - the UTC DATE of this same instant, written into
 *                         package.json by `scripts/tasks/release-date.ts`
 *                         (an `after:bump` hook) and projected by every
 *                         build into CITATION.cff `date-released` and
 *                         .zenodo.json `publication_date` (DEC-002).
 *
 * `release-it` renders the artifact in `after:bump`, before the release
 * commit exists, so a build that asked git for the date of its sources would
 * print the *previous* source commit - a date that a rebuild at the tag can
 * never reproduce, because the release commit itself edits `main.tex`.  Fixing
 * the commit time here makes the two agree by construction: at the tag,
 * `getSourceCommitEpoch()` returns exactly the epoch this render used, and
 * the release artifact rebuilds byte for byte.
 *
 * Every string below is UTC (DEC-002): the project's former fixed offset
 * (UTC-06:00, `PROJECT_ZONE_OFFSET_HOURS`) was removed with the other three
 * CST mechanisms.  git keeps `%ct` in UTC, the PDF stamp is UTC, and
 * `releaseDateUtc` takes the DATE of this same instant, so the commit dates,
 * the printed dates and `metadata.dateReleased` cannot disagree by six hours.
 */

/** `YYYY-MM-DDTHH:MM:SS+00:00` for an epoch second, in UTC. */
export function isoAtUtc(epochSeconds: number): string {
  return `${new Date(epochSeconds * 1000).toISOString().slice(0, 19)}+00:00`;
}

/**
 * The UTC calendar date (`YYYY-MM-DD`) of an epoch second — the value
 * `metadata.dateReleased` holds after a release, and the ONLY value the
 * release path ever writes into it (DEC-002).  Pure: no wall clock, so the
 * hook that consumes it and the test that pins it compute the same string.
 */
export function releaseDateUtc(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().slice(0, 10);
}

function main(): void {
  const now = Math.floor(Date.now() / 1000);
  const stamp = isoAtUtc(now);
  // Non-interactive by design.  release-it confirms each task only in
  // interactive mode, and the waiting time between confirmations is the window
  // in which a rebuild can replace the artifact `github.assets` uploads
  // (04-mersenne-cr v0.5.0 published `v0.5.0-dev@<id>-dirty` while the tag
  // carried the clean version).  `--ci` collapses the sequence to machine
  // speed; the version then comes from `getIncrementedVersionCI`, determined
  // by the commits.  An explicit `--no-ci` later in argv restores the prompts.
  const args = ['--ci', ...process.argv.slice(2)];

  const result = spawnSync(
    'pnpm',
    ['exec', 'dotenv', '-e', '.env', '--', 'release-it', ...args],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        SOURCE_DATE_EPOCH: String(now),
        GIT_AUTHOR_DATE: stamp,
        GIT_COMMITTER_DATE: stamp,
      },
    },
  );

  process.exit(result.status ?? 1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();