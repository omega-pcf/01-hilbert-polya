/**
 * DEC-002 — the date semantics of the release record and of page 1.
 *
 * Option A as the operator ruled it: `package.json` `metadata.dateReleased`
 * is written ONCE by the release (UTC date of the release instant) and every
 * build merely PROJECTS it; `metadata.receivedDate` is STATIC and drives the
 * printed Received; the printed build date is UTC.  The properties pinned
 * here are the ones that make drift impossible rather than merely unlikely:
 *
 *   (1) the release IR's `dateReleased` equals package.json's declared value
 *       under ANY wall clock — a build on a later day cannot move it;
 *   (2) two metadata syncs run on different wall-clock days leave
 *       CITATION.cff / .zenodo.json / src/bibliography.bib byte-identical
 *       (the guard that was missing on 2026-12-16);
 *   (3) the printed Received of main.tex equals `metadata.receivedDate`
 *       rendered as `Month D, YYYY`, and `selfcitations --check` — which
 *       `pnpm run validate` runs — FAILS when the two disagree;
 *   (4) the release writer derives the date from SOURCE_DATE_EPOCH in UTC
 *       (no wall clock, no project offset) and refuses to run without it.
 *
 * Run: `pnpm run test:build` (node:test through tsx).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { MetadataPipeline, assembleReleaseMetadata } from '../tasks/citation.js';
import { nextDateReleased } from '../tasks/release-date.js';
import { formatCivilDate } from '../utils/builddate.js';
import { isoAtUtc, releaseDateUtc } from '../release.js';

const REPO = join(import.meta.dirname, '..', '..');

function repoFile(name: string): string {
  return readFileSync(join(REPO, name), 'utf8');
}

/** The static Received date of this repository (the first deposit's day). */
const FIRST_DEPOSIT_DAY = '2025-11-15';
/** The declared release date: the value `metadata.dateReleased` must carry. */
const DATE_RELEASED_DAY = '2026-12-09';

/**
 * Point `new Date()` / `Date.now()` at a fixed instant and return the
 * restore function.  Nothing of the metadata path may read either — the
 * assertions below fail if someone reintroduces a wall-clock date.
 */
function stubClock(iso: string): () => void {
  const RealDate = globalThis.Date;
  class FakeDate extends RealDate {
    constructor(...args: any[]) {
      if (args.length === 0) super(iso);
      else super(args[0]);
    }
    static now(): number {
      return RealDate.parse(iso);
    }
  }
  globalThis.Date = FakeDate as DateConstructor;
  return () => {
    globalThis.Date = RealDate;
  };
}

function epoch(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

test('(1) dateReleased is projected from package.json under any wall clock', () => {
  const pkg = JSON.parse(repoFile('package.json')) as {
    version: string;
    metadata: { dateReleased: string };
  };
  assert.match(pkg.metadata.dateReleased, /^\d{4}-\d{2}-\d{2}$/, 'declared as a civil date');

  // A build "on a later day": freeze the clock five years ahead, assemble the
  // IR again, and require the declared value back.
  const restore = stubClock('2031-07-04T12:00:00Z');
  try {
    const ir = assembleReleaseMetadata(pkg.version);
    assert.equal(
      ir.dateReleased,
      pkg.metadata.dateReleased,
      'the IR must carry the declared metadata.dateReleased even when the wall clock says otherwise'
    );
  } finally {
    restore();
  }
});

test('(2) two metadata syncs on different wall-clock days are byte-identical', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pcf-release-dates-'));
  const previousCwd = process.cwd();
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    mkdirSync(join(dir, 'build'), { recursive: true });
    cpSync(join(REPO, 'package.json'), join(dir, 'package.json'));
    cpSync(join(REPO, 'citation.csl.json'), join(dir, 'citation.csl.json'));
    cpSync(join(REPO, 'scripts', 'schemas'), join(dir, 'scripts', 'schemas'), { recursive: true });
    process.chdir(dir);

    const syncOnce = (iso: string): Record<string, Buffer> => {
      const restore = stubClock(iso);
      try {
        new MetadataPipeline().sync('0.3.0');
      } finally {
        restore();
      }
      return {
        cff: readFileSync('CITATION.cff'),
        zenodo: readFileSync('.zenodo.json'),
        bib: readFileSync('src/bibliography.bib'),
      };
    };

    const first = syncOnce('2026-12-17T09:00:00Z');
    const second = syncOnce('2027-08-01T23:30:00Z');

    assert.deepEqual(second.cff, first.cff, 'CITATION.cff must not move with the wall clock');
    assert.deepEqual(second.zenodo, first.zenodo, '.zenodo.json must not move with the wall clock');
    assert.deepEqual(second.bib, first.bib, 'the bibliography must not move with the wall clock');

    const declared = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as {
      metadata: { dateReleased: string };
    }).metadata.dateReleased;
    assert.match(first.cff.toString(), new RegExp(`date-released: ${declared}`));
    assert.match(first.zenodo.toString(), new RegExp(`"publication_date": "${declared}"`));
  } finally {
    process.chdir(previousCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(3) the printed Received equals metadata.receivedDate', () => {
  const pkg = JSON.parse(repoFile('package.json')) as { metadata: { receivedDate: string } };
  // STATIC by ruling: the publication_date of the first Zenodo deposit.
  assert.equal(pkg.metadata.receivedDate, FIRST_DEPOSIT_DAY, 'the Received date is static (DEC-002)');

  const tex = repoFile('main.tex');
  const region =
    /% selfcite:begin id="received"\n\\def\\receiveddate\{([^}]*)\}\n% selfcite:end id="received"/.exec(tex);
  assert.ok(region, 'main.tex carries exactly the id="received" selfcite region');
  assert.equal(
    region[1],
    formatCivilDate(pkg.metadata.receivedDate),
    'the printed Received must equal metadata.receivedDate rendered as Month D, YYYY'
  );
  // The page-1 line consumes the macro, not a second literal date.
  assert.match(tex, /\\date\{\\receiveddate;/, 'the \date line reads \receiveddate');
});

test('(3b) selfcitations --check fails when the printed Received and package.json disagree', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pcf-received-check-'));
  try {
    for (const file of ['README.md', 'CITATION.cff', 'main.tex', 'package.json']) {
      cpSync(join(REPO, file), join(dir, file));
    }
    const check = (): number =>
      spawnSync(join(REPO, 'node_modules', '.bin', 'tsx'), [join(REPO, 'scripts', 'tasks', 'selfcitations.ts'), '--check'], {
        cwd: dir,
        encoding: 'utf8',
      }).status ?? -1;

    assert.equal(check(), 0, 'the committed tree is green at rest');

    // Drift the printed value only — package.json still declares 2026-12-15.
    const texPath = join(dir, 'main.tex');
    const drifted = readFileSync(texPath, 'utf8').replace(
      '\\def\\receiveddate{November 15, 2025}',
      '\\def\\receiveddate{November 16, 2025}'
    );
    assert.notEqual(drifted, readFileSync(texPath, 'utf8'), 'the fixture must actually drift');
    writeFileSync(texPath, drifted);
    assert.equal(check(), 1, 'validate must FAIL when the printed Received and package.json disagree');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(4) the release writer stamps the UTC date of SOURCE_DATE_EPOCH', () => {
  const pkgJson = repoFile('package.json');

  // The UTC date of the instant — not a project-zone date: 02:00 UTC on the
  // 16th is the 16th in UTC even though UTC-06:00 would still say the 15th.
  assert.equal(nextDateReleased(pkgJson, String(epoch('2026-12-16T02:00:00Z'))), '2026-12-16');
  assert.equal(nextDateReleased(pkgJson, String(epoch('2026-12-15T23:59:59Z'))), '2026-12-15');
  assert.equal(releaseDateUtc(epoch('2026-12-16T02:00:00Z')), '2026-12-16');

  // The ISO stamp release.ts hands to GIT_*_DATE is UTC too.
  assert.equal(isoAtUtc(epoch('2026-12-15T18:30:00Z')), '2026-12-15T18:30:00+00:00');
  assert.ok(isoAtUtc(epoch('2026-12-15T18:30:00Z')).endsWith('+00:00'));

  // No stamp, no date: the writer refuses instead of re-releasing the
  // previous date silently.
  assert.throws(() => nextDateReleased(pkgJson, undefined), /SOURCE_DATE_EPOCH/);
  assert.throws(() => nextDateReleased(pkgJson, 'not-an-epoch'), /SOURCE_DATE_EPOCH/);

  // The value it writes is already declared and well-formed.
  const declared = (JSON.parse(pkgJson) as { metadata: { dateReleased: string } }).metadata.dateReleased;
  assert.match(declared, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(declared, DATE_RELEASED_DAY, 'seeded with the declared release date (DEC-002)');
});
