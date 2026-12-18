#!/usr/bin/env tsx
/**
 * The merged (n+1) artifact — multi-artifact build spec §2d.
 *
 * A repository that declares MORE THAN ONE artifact emits one extra PDF,
 * `build/merged-v<version>.pdf`: the sequential join of every artifact's PDF
 * in DECLARATION order (the same order as compilation).  There is no
 * configuration — the trigger is `artifacts.length > 1` and the order is the
 * declaration, exactly like the compile loop; both are mechanism constants.
 *
 * `pdfunite` (poppler — already a family host dependency through
 * `pdftotext`/`pdftoppm`) does the join.  It is NOT byte-stable on its own:
 * two consecutive runs of the same inputs differ in the trailer `/ID` (and
 * its length, because a PDF hex string may carry an odd nibble).  The
 * `/ID` array is therefore replaced with a content-derived one in TypeScript:
 * the bytes with the trailer `/ID` blanked to a fixed placeholder are hashed
 * with SHA-256 and the two 32-hex halves of that digest become the new IDs.
 * The rewrite is pure (same bytes in ⇒ same bytes out), idempotent on its own
 * output (the second pass blanks the same region to the same placeholder), and
 * it never touches an xref offset: the trailer is the last thing in the file.
 *
 * `qpdf --deterministic-id` was tested and REJECTED as the mechanism
 * (environment-blocked on the working mount), and `pdfjam`/`gs` are rejected
 * because both stamp current-time metadata (spec §2d).
 *
 * Gates, run BEFORE the swap so a bad merge never replaces the committed
 * artifact: two consecutive merges byte-identical (determinism, the same
 * doctrine as `generate:figures`), `pages(merged) = Σ pages(artifacts)` parsed
 * from `pdfinfo`, and `verifyPdf` (non-empty, extractable text).
 *
 * Semantics: the merged copy is the READING/DEPOSIT EDITION; the artifacts
 * remain canonical.  It concatenates pages only — outlines/bookmarks of the
 * parts are not merged.
 */
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { artifactOutputPdf } from '../utils/artifacts.js';
import { verifyPdf } from './compile.js';
import type { ReleaseConfig } from '../types.js';

/** The build filename stem of the merged artifact (mechanism constant). */
export const MERGED_OUTPUT = 'merged';

/** `build/merged-v<version>.pdf` — the reading/deposit edition of the release. */
export function mergedOutputPdf(config: { buildDir: string; version: string }): string {
  return `${config.buildDir}/${MERGED_OUTPUT}-v${config.version}.pdf`;
}

/* ------------------------------------------------------- /ID normalization */

/** The `/ID` marker whose trailer array is replaced. */
const ID_MARKER = Buffer.from('/ID');
/** Blanking placeholder: `/ID [<0…0><0…0>]`, 32 hex characters per half. */
const ID_BLANK = `/ID [<${'0'.repeat(32)}><${'0'.repeat(32)}>]`;

function isPdfSpace(byte: number | undefined): boolean {
  return byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d;
}

/**
 * The `[start, end)` span of the trailer `/ID [...]` array, or `[-1, -1]`.
 *
 * Anchored from BOTH ends, because the array cannot be parsed forward: the two
 * random IDs are written as raw 16-byte PDF strings — poppler does not escape
 * them — so the content may contain `(`, `)`, `\` or even `]`.  The trailer is
 * the last thing in the file (`startxref`, `%%EOF` follow), hence the array's
 * closing bracket is the LAST `]` the file carries, and the array's opening
 * `/ID [` is found by searching backwards from the end.
 */
function trailerIdSpan(bytes: Buffer): [number, number] {
  for (let searchFrom = bytes.length; searchFrom > 0; ) {
    const start = bytes.lastIndexOf(ID_MARKER, searchFrom - 1);
    if (start === -1) break;
    searchFrom = start;
    let i = start + ID_MARKER.length;
    while (isPdfSpace(bytes[i])) i += 1;
    if (bytes[i] !== 0x5b) continue; // `/ID` not followed by `[` — keep looking back
    const close = bytes.lastIndexOf(0x5d);
    if (close <= i) return [-1, -1];
    return [start, close + 1];
  }
  return [-1, -1];
}

/**
 * Replace the trailer `/ID` of a PDF with a content-derived one — pure and
 * idempotent (see the header).  Throws when the file carries no trailer
 * `/ID [...]`: a merge result that cannot be made deterministic must fail the
 * build, not ship a byte-unstable release.
 */
export function normalizePdfId(bytes: Buffer): Buffer {
  const [start, end] = trailerIdSpan(bytes);
  if (start === -1) {
    throw new Error('pdfunite output carries no trailer `/ID [...]` array to normalize');
  }
  const body = Buffer.concat([bytes.subarray(0, start), Buffer.from(ID_BLANK), bytes.subarray(end)]);
  const digest = createHash('sha256').update(body).digest('hex');
  const canonical = `/ID [<${digest.slice(0, 32)}><${digest.slice(32, 64)}>]`;
  return Buffer.concat([bytes.subarray(0, start), Buffer.from(canonical), bytes.subarray(end)]);
}

/* ------------------------------------------------------------------ merge */

function pdfunite(inputs: string[], output: string): void {
  const result = spawnSync('pdfunite', [...inputs, output], { encoding: 'utf8' });
  if (result.error) {
    throw new Error(`pdfunite could not run (${result.error.message}); poppler-utils is a host dependency`);
  }
  if (result.status !== 0) {
    throw new Error(`pdfunite failed with exit code ${result.status}: ${(result.stderr || '').trim()}`);
  }
}

/** The `Pages:` line of `pdfinfo`, or a thrown error naming the file. */
export function pdfPageCount(pdf: string): number {
  const info = spawnSync('pdfinfo', [pdf], { encoding: 'utf8' });
  if (info.status !== 0) {
    throw new Error(`pdfinfo failed on ${pdf} (exit ${info.status}): ${(info.stderr || '').trim()}`);
  }
  const match = /^Pages:\s+(\d+)/m.exec(info.stdout ?? '');
  if (!match) throw new Error(`pdfinfo printed no "Pages:" line for ${pdf}`);
  return parseInt(match[1], 10);
}

/**
 * Build the merged artifact from the DECLARED order and swap it into place.
 * Every gate runs on staged bytes; the committed `merged-v*` is replaced by a
 * single rename only once the new bytes are proven.
 */
export function mergeArtifacts(config: ReleaseConfig): string {
  const inputs = config.artifacts.map((artifact) => artifactOutputPdf(config, artifact));
  for (const input of inputs) {
    if (!existsSync(input)) throw new Error(`merge: input PDF not found: ${input}`);
  }

  const target = mergedOutputPdf(config);
  const firstPass = `${target}.a.tmp`;
  const secondPass = `${target}.b.tmp`;
  const staged = `${target}.tmp`;
  try {
    // Determinism gate: two consecutive joins of the same inputs, each with
    // its `/ID` normalized, must be byte-identical — otherwise the release
    // checksum would depend on which run a mirror happened to upload.
    pdfunite(inputs, firstPass);
    pdfunite(inputs, secondPass);
    const first = normalizePdfId(readFileSync(firstPass));
    const second = normalizePdfId(readFileSync(secondPass));
    if (!first.equals(second)) {
      throw new Error(
        `merge determinism gate: two consecutive merges of ${inputs.join(' + ')} are not byte-identical ` +
          `(${first.length} vs ${second.length} bytes)`
      );
    }

    const expectedPages = inputs.reduce((sum, pdf) => sum + pdfPageCount(pdf), 0);
    writeFileSync(staged, first);
    verifyPdf(staged);
    const pages = pdfPageCount(staged);
    if (pages !== expectedPages) {
      throw new Error(
        `merge page-sum gate: ${target} has ${pages} page(s), the artifacts sum to ${expectedPages}`
      );
    }

    renameSync(staged, target);
    console.log(`✓ Merged ${inputs.length} artifact(s) into ${target} (${pages} pages, byte-stable)`);
    return target;
  } finally {
    rmSync(firstPass, { force: true });
    rmSync(secondPass, { force: true });
    rmSync(staged, { force: true });
  }
}
