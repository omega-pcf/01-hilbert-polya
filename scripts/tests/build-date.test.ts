/**
 * Property tests for the BUILD EPOCH and the PRINTED DATE.
 *
 * The epoch that stamps the PDF (and the page-1 "Last modified" date) is the
 * commit time of the LAST CHANGE TO THE SOURCES:
 *
 *   git log -1 --format=%ct -- <main.tex + src/**\/*.{tex,cls,sty,bib}, sorted>
 *
 * The properties pinned here are the ones the design promises:
 *
 *   (a) the epoch equals `git log -1 --format=%ct -- <sources>` and the date
 *       printed on page 1 is that instant formatted in UTC (DEC-002 removed
 *       the former UTC-06:00 project offset with the other three CST
 *       mechanisms);
 *   (b) rebuilding the same tree twice yields byte-identical PDFs;
 *   (c) a commit that only lands ARTIFACTS does not move the date - the trap:
 *       a HEAD-wide stamp prints the previous commit in the PDF it records and
 *       the next build prints another date, forever;
 *   (d) a commit that touches a SOURCE does move the date;
 *   (e) a dirty tree keeps the date of the last source commit and the
 *       development identifier carries `-dirty`;
 *   (f) an explicit SOURCE_DATE_EPOCH still wins over the derived value, and a
 *       source set with no history falls back to the content-digest window.
 *
 * The first group runs against throwaway git repositories (no Docker): it
 * drives the real `getSourceEpoch` and the real `git log`. The render group
 * drives the real `compilePDF` through Docker, so it fails if the build stops
 * writing `builddate.tex` or the frontmatter goes back to `\today`. The
 * printed date is read with `pdftotext -f 1 -l 1` (the space matters: poppler
 * >= 26 rejects the unspaced form).
 *
 * Run: `pnpm run test:build` (node:test through tsx). The render tests are
 * skipped with a visible reason when Docker is unavailable.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { compilePDF } from '../tasks/compile.js';
import { computeDisplayVersion } from '../tasks/selfcitations.js';
import { EPOCH_BASE, EPOCH_WINDOW, getSourceEpoch, sourceFiles } from '../utils/git.js';
import { artifactOutputPdf, resolveArtifacts } from '../utils/artifacts.js';
import { formatBuildDate, formatCivilDate } from '../utils/builddate.js';
import type { ReleaseConfig } from '../types.js';

const VERSION = '1.0.0';
/** The transition-default artifact: the resolver decides, never this file. */
const ARTIFACT = resolveArtifacts({})[0];
const OUTPUT_PDF = artifactOutputPdf({ buildDir: 'build', version: VERSION }, ARTIFACT);

/** Epochs two years apart inside the family's build window. */
const EPOCH_A = 1735689600; // 2025-01-01T00:00:00Z
const EPOCH_B = 1770000000; // 2026-02-02T02:40:00Z

/** Commit instants of the epoch fixtures, one day apart. */
const COMMIT_SOURCE_1 = '2025-03-04T12:00:00Z';
const COMMIT_ARTIFACT = '2025-03-05T12:00:00Z';
const COMMIT_SOURCE_2 = '2025-03-06T12:00:00Z';
const SOURCE_1_EPOCH = Date.parse(COMMIT_SOURCE_1) / 1000;
const SOURCE_2_EPOCH = Date.parse(COMMIT_SOURCE_2) / 1000;

const TEX = [
  '\\documentclass{article}',
  '\\input{build/builddate}',
  '\\title{Date fixture}',
  '\\date{\\builddate}',
  '\\begin{document}',
  '\\maketitle',
  '\\end{document}',
  '',
].join('\n');

function config(): ReleaseConfig {
  return {
    version: VERSION,
    buildDir: 'build',
    checksumsFile: 'checksums.txt',
    artifacts: [ARTIFACT],
  };
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function git(cwd: string, date: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args],
    {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    }
  ).trim();
}

/** `git log -1 --format=%ct -- <files>` read from the outside, as the oracle. */
function gitSourceEpoch(cwd: string, files: string[]): number {
  const out = execFileSync('git', ['log', '-1', '--format=%ct', '--', ...files], {
    cwd,
    encoding: 'utf8',
  }).trim();
  return parseInt(out, 10);
}

/** A git fixture with `main.tex` + `src/chapter.tex`, committed at `date`. */
function sourceFixture(date = COMMIT_SOURCE_1): string {
  const dir = mkdtempSync(join(tmpdir(), 'pcf-epoch-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'main.tex'), TEX);
  writeFileSync(join(dir, 'src', 'chapter.tex'), 'First version of the chapter.\n');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.2.3' }, null, 2));
  git(dir, date, 'init', '-q', '-b', 'main');
  git(dir, date, 'add', '-A');
  git(dir, date, 'commit', '-q', '-m', 'fixture: record the initial sources');
  return dir;
}

/** Run `fn` from `dir`, restoring cwd and SOURCE_DATE_EPOCH afterwards. */
function inDir(dir: string, fn: () => void): void {
  const previousCwd = process.cwd();
  const previousEpoch = process.env.SOURCE_DATE_EPOCH;
  delete process.env.SOURCE_DATE_EPOCH;
  try {
    process.chdir(dir);
    fn();
  } finally {
    process.chdir(previousCwd);
    if (previousEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = previousEpoch;
  }
}

/** The text of page 1, whitespace-collapsed. */
function pageOne(pdf: string): string {
  const result = spawnSync('pdftotext', ['-f', '1', '-l', '1', pdf, '-'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `pdftotext failed: ${(result.stderr || '').trim()}`);
  return result.stdout.replace(/\s+/g, ' ').trim();
}

/** The `/CreationDate` instant of a PDF, as epoch seconds. */
function creationDate(pdf: string): number {
  const match = readFileSync(pdf)
    .toString('latin1')
    .match(/\/CreationDate\s*\(D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  assert.ok(match, 'the PDF carries no /CreationDate');
  const [, year, month, day, hour, minute, second] = match;
  return Date.UTC(
    Number(year), Number(month) - 1, Number(day),
    Number(hour), Number(minute), Number(second)
  ) / 1000;
}

/** Docker is the renderer of the pipeline; without it the property cannot run. */
function dockerAvailable(): boolean {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

test('formatBuildDate reads the epoch in UTC (DEC-002)', () => {
  // EPOCH_A is midnight UTC: the old UTC-06:00 offset printed the PREVIOUS
  // day (December 31, 2024) — the exact six-hour drift the offset created
  // between the printed day and the UTC /CreationDate.  Both assertions below
  // pin the zone removal: the UTC day wins, and the offset day must not come
  // back.
  assert.equal(formatBuildDate(EPOCH_A), 'January 1, 2025');
  assert.notEqual(formatBuildDate(EPOCH_A), 'December 31, 2024', 'the UTC-06:00 offset is gone');
  assert.equal(formatBuildDate(EPOCH_B), 'February 2, 2026');
  assert.equal(formatBuildDate(EPOCH_B), formatBuildDate(EPOCH_B), 'deterministic');
  // formatCivilDate (page-1 Received) is zone-free by construction.
  assert.equal(formatCivilDate('2026-12-15'), 'December 15, 2026');
  assert.equal(formatCivilDate('2026-01-02'), 'January 2, 2026');
  assert.throws(() => formatCivilDate('15-12-2026'), /civil date/);
  assert.throws(() => formatCivilDate('2026-13-01'), /civil date/);
});

test('(a) the epoch is `git log -1 --format=%ct -- <sources>`', () => {
  const dir = sourceFixture();
  try {
    inDir(dir, () => {
      const files = sourceFiles(ARTIFACT);
      assert.deepEqual(files, ['main.tex', 'src/chapter.tex'], 'the digest source set');
      assert.equal(getSourceEpoch(), gitSourceEpoch(dir, files));
      assert.equal(getSourceEpoch(), SOURCE_1_EPOCH);
      assert.equal(formatBuildDate(getSourceEpoch()), 'March 4, 2025');
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(c) a commit that only lands artifacts does not move the date', () => {
  const dir = sourceFixture();
  try {
    writeFileSync(join(dir, 'checksums.txt'), 'deadbeef  build/document-v1.0.0.pdf\n');
    mkdirSync(join(dir, 'build'), { recursive: true });
    writeFileSync(join(dir, 'build', 'document-v1.0.0.pdf'), '%PDF-1.4 fixture\n');
    git(dir, COMMIT_ARTIFACT, 'add', '-A');
    git(dir, COMMIT_ARTIFACT, 'commit', '-q', '-m', 'fixture: land the artifacts');
    inDir(dir, () => {
      assert.equal(getSourceEpoch(), SOURCE_1_EPOCH, 'artifacts are not sources');
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(d) a commit that touches a source moves the date', () => {
  const dir = sourceFixture();
  try {
    writeFileSync(join(dir, 'src', 'chapter.tex'), 'Second version of the chapter.\n');
    git(dir, COMMIT_SOURCE_2, 'add', '-A');
    git(dir, COMMIT_SOURCE_2, 'commit', '-q', '-m', 'fixture: change a source');
    inDir(dir, () => {
      assert.equal(getSourceEpoch(), SOURCE_2_EPOCH);
      assert.notEqual(getSourceEpoch(), SOURCE_1_EPOCH);
      assert.equal(formatBuildDate(getSourceEpoch()), 'March 6, 2025');
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(e) a dirty tree keeps the date and marks the dev identifier dirty', () => {
  const dir = sourceFixture();
  try {
    writeFileSync(join(dir, 'src', 'chapter.tex'), 'Uncommitted change.\n');
    inDir(dir, () => {
      assert.equal(getSourceEpoch(), SOURCE_1_EPOCH, 'the date is the last SOURCE commit');
      assert.match(computeDisplayVersion(), /^v\d+\.\d+\.\d+-dev@[0-9a-f]{7}-dirty$/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(f) SOURCE_DATE_EPOCH wins and a history-less source set falls back', () => {
  const dir = sourceFixture();
  try {
    inDir(dir, () => {
      process.env.SOURCE_DATE_EPOCH = String(EPOCH_B);
      assert.equal(getSourceEpoch(), EPOCH_B, 'an explicit epoch wins');

      // A tree with no git history at all: the digest window is the fallback.
      delete process.env.SOURCE_DATE_EPOCH;
      rmSync(join(dir, '.git'), { recursive: true, force: true });
      const fallback = getSourceEpoch();
      assert.ok(
        fallback >= EPOCH_BASE && fallback < EPOCH_BASE + EPOCH_WINDOW,
        'the fallback lands inside the documented window'
      );
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  '(b) rebuilding the same tree twice prints the source-commit date, byte for byte',
  { skip: dockerAvailable() ? false : 'docker is not available' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'pcf-build-date-git-'));
    const previousCwd = process.cwd();
    try {
      mkdirSync(join(dir, 'src'));
      writeFileSync(join(dir, 'main.tex'), TEX);
      writeFileSync(join(dir, 'src', 'chapter.tex'), 'Only chapter.\n');
      writeFileSync(join(dir, '.latexmkrc'), readFileSync(join(previousCwd, '.latexmkrc')));
      git(dir, COMMIT_SOURCE_1, 'init', '-q', '-b', 'main');
      git(dir, COMMIT_SOURCE_1, 'add', '-A');
      git(dir, COMMIT_SOURCE_1, 'commit', '-q', '-m', 'fixture: record the sources');

      inDir(dir, () => {
        assert.equal(getSourceEpoch(), SOURCE_1_EPOCH);

        compilePDF(config(), ARTIFACT);
        const first = readFileSync(join(dir, OUTPUT_PDF));
        const firstText = pageOne(join(dir, OUTPUT_PDF));
        assert.match(firstText, new RegExp(formatBuildDate(SOURCE_1_EPOCH)));
        assert.equal(creationDate(join(dir, OUTPUT_PDF)), SOURCE_1_EPOCH, 'the stamp is the epoch');

        compilePDF(config(), ARTIFACT);
        const second = readFileSync(join(dir, OUTPUT_PDF));
        assert.equal(sha256(second), sha256(first), 'the same tree renders identical bytes');
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);

test(
  'the printed date and the CreationDate follow the epoch they are given',
  { skip: dockerAvailable() ? false : 'docker is not available' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'pcf-build-date-'));
    const previousCwd = process.cwd();
    const previousEpoch = process.env.SOURCE_DATE_EPOCH;
    delete process.env.SOURCE_DATE_EPOCH;
    try {
      mkdirSync(join(dir, 'build'));
      writeFileSync(join(dir, 'main.tex'), TEX);
      // The pipeline renders through the repository's .latexmkrc (out_dir =
      // build); the fixture carries the same file so compilePDF's staging path
      // is the one the release build uses.
      writeFileSync(join(dir, '.latexmkrc'), readFileSync(join(previousCwd, '.latexmkrc')));
      process.chdir(dir);

      // Epoch A, twice: the second render must reproduce the first byte for
      // byte, including the page-1 date.
      compilePDF(config(), ARTIFACT, { epoch: EPOCH_A });
      const first = readFileSync(join(dir, OUTPUT_PDF));
      const firstText = pageOne(join(dir, OUTPUT_PDF));
      assert.match(firstText, new RegExp(formatBuildDate(EPOCH_A)));
      assert.equal(creationDate(join(dir, OUTPUT_PDF)), EPOCH_A, 'the stamp is the epoch');
      assert.equal(formatBuildDate(creationDate(join(dir, OUTPUT_PDF))), formatBuildDate(EPOCH_A),
        'the printed date and the stamp agree');

      compilePDF(config(), ARTIFACT, { epoch: EPOCH_A });
      const second = readFileSync(join(dir, OUTPUT_PDF));
      assert.equal(sha256(second), sha256(first), 'the same epoch renders identical bytes');

      // Epoch B: the printed date and the stamp move TOGETHER.
      compilePDF(config(), ARTIFACT, { epoch: EPOCH_B });
      const laterText = pageOne(join(dir, OUTPUT_PDF));
      assert.match(laterText, new RegExp(formatBuildDate(EPOCH_B)));
      assert.notEqual(laterText, firstText, 'a different epoch prints a different date');
      assert.equal(creationDate(join(dir, OUTPUT_PDF)), EPOCH_B);
      assert.notEqual(sha256(readFileSync(join(dir, OUTPUT_PDF))), sha256(first));
    } finally {
      process.chdir(previousCwd);
      if (previousEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
      else process.env.SOURCE_DATE_EPOCH = previousEpoch;
      rmSync(dir, { recursive: true, force: true });
    }
  }
);