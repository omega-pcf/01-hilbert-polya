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
 *   (3) the printed Received of main.tex is the EXACT shape of
 *       `metadata.receivedDate`'s state — the whole `Received: <date>; `
 *       prefix when the field is non-blank, nothing when it is empty — the
 *       `\date` line consumes `\receiveddate` with no literal `;` after it and
 *       `\datename` is empty, and `selfcitations --check` — which
 *       `pnpm run validate` runs — FAILS on every one of those drifts;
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

/** The exact line between the `id="received"` markers of a tex source. */
function regionOf(text: string): string {
  const at = text.indexOf('% selfcite:begin id="received"');
  if (at < 0) return '';
  const start = text.indexOf('\n', at) + 1;
  const end = text.indexOf('% selfcite:end id="received"', start);
  if (end < 0) return '';
  return text.slice(start, text.lastIndexOf('\n', end)).trim();
}

/** The static Received date of this repository: the publication_date of
 * the first Zenodo deposit (record 17619487). */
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

    // Byte-identity via Buffer.equals (never strict deepEqual on Buffers:
    // node 26's assertion diff on a failing typed-array comparison allocates
    // without bound — the OOM class found on 2026-12-20).
    assert.ok(second.cff.equals(first.cff), 'CITATION.cff must not move with the wall clock');
    assert.ok(second.zenodo.equals(first.zenodo), '.zenodo.json must not move with the wall clock');
    assert.ok(second.bib.equals(first.bib), 'the bibliography must not move with the wall clock');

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

test('(3) the printed Received matches metadata.receivedDate', () => {
  const pkg = JSON.parse(repoFile('package.json')) as { metadata: { receivedDate: string } };
  const received = pkg.metadata.receivedDate;
  // Read before the assertion below: node:assert/strict's equal() asserts
  // `actual is typeof expected`, so it narrows the field to the constant's
  // literal type and an `=== ''` after it would be dead code to tsc.
  const blank = received === '';
  // STATIC by ruling: the publication_date of the first Zenodo deposit, or
  // the empty string while this repository has no deposit (DEC-002).
  assert.equal(received, FIRST_DEPOSIT_DAY, 'the Received date is static (DEC-002)');

  const tex = repoFile('main.tex');
  const region = regionOf(tex);
  const expected = blank
    ? '\\def\\receiveddate{}'
    : `\\def\\receiveddate{\\textbf{Received:} ${formatCivilDate(received)}; }`;
  assert.equal(
    region,
    expected,
    'the region is the exact shape of the field: the whole Received prefix (label, value, separator) when non-blank, nothing when blank'
  );

  // The page-1 line consumes the macro and types no ";" after it — the
  // separator lives inside the macro, so a blank value prints no punctuation.
  assert.match(
    tex,
    /\\date\{\\receiveddate\\textbf\{Last modified:\}/,
    'the \\date line consumes \\receiveddate without a literal ;'
  );
  assert.ok(!tex.includes('\\receiveddate;'), 'no literal ; follows \\receiveddate');
  // amsart prints \\date through \\@setdate = \\datename\\ \\@date, and the
  // label now lives inside the macro: a non-empty \\datename would print it twice.
  assert.match(tex, /\\renewcommand\{\\datename\}\{\}/, 'the \\datename slot must be empty');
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

    const texPath = join(dir, 'main.tex');
    const clean = readFileSync(texPath, 'utf8');

    // (a) the region's shape: a stale non-empty region over a blank field —
    // and an empty one over a non-blank field — must both fail the gate.
    const regionDrift = clean.replace(
      regionOf(clean),
      '\\def\\receiveddate{\\textbf{Received:} January 1, 2000; }'
    );
    assert.notEqual(regionDrift, clean, 'the fixture must actually drift');
    writeFileSync(texPath, regionDrift);
    assert.equal(check(), 1, 'selfcitations:check must FAIL when the region does not match metadata.receivedDate');

    // (b) a literal ";" after \\receiveddate: the separator lives inside the
    // macro, so the date line must not type it (it would print orphaned
    // punctuation while the field is blank).
    const compositionDrift = regionDrift.replace(
      '\\date{\\receiveddate\\textbf{Last modified:}',
      '\\date{\\receiveddate; \\textbf{Last modified:}'
    );
    assert.notEqual(compositionDrift, regionDrift, 'the fixture must actually drift');
    writeFileSync(texPath, compositionDrift);
    assert.equal(
      check(),
      1,
      'selfcitations:check must FAIL when the \\date line types a literal ; after \\receiveddate'
    );

    // (c) amsart prefixes \\date with \\datename: a non-empty slot would
    // print the Received label a second time.
    const datenameDrift = compositionDrift.replace(
      '\\renewcommand{\\datename}{}',
      '\\renewcommand{\\datename}{\\textbf{Received:}}'
    );
    assert.notEqual(datenameDrift, compositionDrift, 'the fixture must actually drift');
    writeFileSync(texPath, datenameDrift);
    assert.equal(check(), 1, 'selfcitations:check must FAIL when \\datename is not empty');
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
