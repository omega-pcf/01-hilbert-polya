/**
 * Property test for the PRINTED DATE.
 *
 * The date the paper prints on page 1 ("Last modified") must derive from the
 * same content epoch that stamps the PDF, never from the wall clock. The two
 * properties pinned here are:
 *
 *   (i)  two renders of the SAME tree under different SOURCE_DATE_EPOCH values
 *        print different dates, and each printed date is the one the epoch
 *        names in the project zone; /CreationDate names the same instant, so
 *        the printed date and the PDF timestamp move TOGETHER;
 *   (ii) the SAME epoch rendered twice yields a byte-identical PDF - the
 *        property `\today` could not have off the day it ran.
 *
 * The fixture is a throwaway directory holding a minimal article that inputs
 * `build/builddate` exactly as the manuscript's frontmatter does; the test
 * drives the real `compilePDF` through Docker, so it fails if the build stops
 * writing `builddate.tex` or the frontmatter goes back to `\today`. The
 * printed date is read with `pdftotext -f 1 -l 1` (the space matters: poppler
 * >= 26 rejects the unspaced form).
 *
 * Run: `pnpm run test:build` (node:test through tsx). Skipped with a visible
 * reason when Docker is unavailable.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { compilePDF } from '../tasks/compile.js';
import { formatBuildDate } from '../utils/builddate.js';
import type { ReleaseConfig } from '../types.js';

const VERSION = '1.0.0';
const OUTPUT_PDF = `build/document-v${VERSION}.pdf`;

/** Epochs two years apart inside the family's build window. */
const EPOCH_A = 1735689600; // 2025-01-01T00:00:00Z
const EPOCH_B = 1770000000; // 2026-02-02T02:40:00Z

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
    sourceTex: 'main.tex',
    outputPdf: OUTPUT_PDF,
    checksumsFile: 'checksums.txt',
  };
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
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

test('formatBuildDate reads the epoch in the project zone', () => {
  assert.equal(formatBuildDate(EPOCH_A), 'December 31, 2024');
  assert.equal(formatBuildDate(EPOCH_B), 'February 1, 2026');
  assert.equal(formatBuildDate(EPOCH_B), formatBuildDate(EPOCH_B), 'deterministic');
});

test(
  'the printed date and the CreationDate follow the content epoch',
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
      compilePDF(config(), EPOCH_A);
      const first = readFileSync(join(dir, OUTPUT_PDF));
      const firstText = pageOne(join(dir, OUTPUT_PDF));
      assert.match(firstText, new RegExp(formatBuildDate(EPOCH_A)));
      assert.equal(creationDate(join(dir, OUTPUT_PDF)), EPOCH_A, 'the stamp is the epoch');
      assert.equal(formatBuildDate(creationDate(join(dir, OUTPUT_PDF))), formatBuildDate(EPOCH_A),
        'the printed date and the stamp agree');

      compilePDF(config(), EPOCH_A);
      const second = readFileSync(join(dir, OUTPUT_PDF));
      assert.equal(sha256(second), sha256(first), 'the same epoch renders identical bytes');

      // Epoch B: the printed date and the stamp move TOGETHER.
      compilePDF(config(), EPOCH_B);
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