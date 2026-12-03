import { rmSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';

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
/**
 * Leave `buildDir` holding exactly the current release: the intermediates and
 * staging files gone, every versioned PDF except `document-v<version>.pdf`
 * removed.  The entry point of `pnpm run build:cleanup` — the same two purges
 * the build runs itself, available on demand after a failed render or before
 * a release.  A removed versioned PDF that was TRACKED shows up as a deletion
 * in `git status`; that is the family's model (one published PDF lives in the
 * repository), and committing the deletion is the caller's decision.
 */
export function cleanBuildArtifacts(buildDir: string, version: string): void {
  cleanBuildIntermediates(buildDir);
  cleanupOldVersions(buildDir, `document-v${version}.pdf`);
}

function main(): void {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  console.log(
    `🧹 build:cleanup — purging intermediates and non-current PDFs in build/ ` +
      `(keeping document-v${pkg.version}.pdf)`
  );
  cleanBuildArtifacts('build', pkg.version);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
