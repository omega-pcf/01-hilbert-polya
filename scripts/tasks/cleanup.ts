import { rmSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { join } from 'path';

/** A published artifact, as opposed to an intermediate or a staging file. */
const VERSIONED_PDF = /^document-v\d+\.\d+\.\d+\.pdf$/;

/**
 * Purge everything in `build/` EXCEPT the versioned PDFs.
 *
 * The intermediates must go before the render: hyperref writes .out files in
 * UTF-16 and, if stale, the next run dies with
 * "File ended while scanning use of \@newl@bel"; a shallow cleanup also misses
 * the per-chapter files under `build/src/`.  The versioned PDFs survive on
 * purpose — one of them is a TRACKED file, and a failed render must leave it
 * byte-identical in the working tree, so the committed document can never
 * disappear just because a build broke.
 */
export function cleanBuildIntermediates(buildDir: string): void {
  if (!existsSync(buildDir)) {
    mkdirSync(buildDir, { recursive: true });
    return;
  }

  const entries = readdirSync(buildDir);
  const removed: string[] = [];
  for (const entry of entries) {
    if (VERSIONED_PDF.test(entry)) continue;
    rmSync(join(buildDir, entry), { recursive: true, force: true });
    removed.push(entry);
  }

  if (removed.length > 0) {
    console.log(`\n🧹 Cleared ${removed.length} build intermediate(s)...`);
  }
}

/**
 * Remove the versioned PDFs of earlier releases, keeping the artifact that was
 * just published.  Called AFTER a successful swap, never before the render:
 * deleting the versioned PDF first is what used to leave the tracked document
 * missing whenever the compile failed.
 */
export function cleanupOldVersions(buildDir: string, keep?: string): void {
  if (!existsSync(buildDir)) {
    mkdirSync(buildDir, { recursive: true });
    return;
  }

  const oldPdfs = readdirSync(buildDir).filter(
    f => VERSIONED_PDF.test(f) && f !== keep
  );

  if (oldPdfs.length > 0) {
    console.log(`\n🧹 Cleaning up ${oldPdfs.length} old PDF version(s)...`);
    for (const pdf of oldPdfs) {
      console.log(`  ✓ Removed ${pdf}`);
      rmSync(join(buildDir, pdf), { force: true });
    }
  }
}