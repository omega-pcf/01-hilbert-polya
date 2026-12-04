import { spawnSync } from 'child_process';

/**
 * The one keystroke that cuts a release, with a single timestamp for the
 * three places that must agree:
 *
 *   SOURCE_DATE_EPOCH   - what the render prints and stamps into the PDF;
 *   GIT_AUTHOR_DATE     - the author time of `chore: release vX.Y.Z`;
 *   GIT_COMMITTER_DATE  - its committer time (what `git log --format=%ct`
 *                         reports, and therefore what a rebuild derives).
 *
 * `release-it` renders the artifact in `after:bump`, before the release
 * commit exists, so a build that asked git for the date of its sources would
 * print the *previous* source commit - a date that a rebuild at the tag can
 * never reproduce, because the release commit itself edits `main.tex`.  Fixing
 * the commit time here makes the two agree by construction: at the tag,
 * `getSourceCommitEpoch()` returns exactly the epoch this render used, and the
 * release artifact rebuilds byte for byte.
 *
 * The zone is the project's fixed offset (UTC-06:00), written into the ISO
 * string: git keeps `%ct` in UTC, so the offset only has to be the same one
 * the build prints its date in.
 */
const PROJECT_ZONE_OFFSET_HOURS = -6;

/** `YYYY-MM-DDTHH:MM:SS-06:00` for an epoch second, read at the project zone. */
export function isoAtProjectZone(epochSeconds: number): string {
  const sign = PROJECT_ZONE_OFFSET_HOURS < 0 ? '-' : '+';
  const abs = Math.abs(PROJECT_ZONE_OFFSET_HOURS);
  const date = new Date((epochSeconds + PROJECT_ZONE_OFFSET_HOURS * 3600) * 1000);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}` +
    `${sign}${pad(abs)}:00`
  );
}

function main(): void {
  const now = Math.floor(Date.now() / 1000);
  const stamp = isoAtProjectZone(now);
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