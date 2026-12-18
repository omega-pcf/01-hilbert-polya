import { rmSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { spawnSync } from 'child_process';
import { TRANSITION_DEFAULT_OUTPUT, resolveArtifacts, type PackageJsonLike } from '../utils/artifacts.js';
import { MERGED_OUTPUT } from './merge.js';
import type { ArtifactConfig } from '../types.js';

/**
 * A published artifact, as opposed to an intermediate or a staging file:
 * `<output>-vX.Y.Z.pdf` for ANY declared artifact (`document-v…` is what a
 * repository without an `artifacts` array produces, spec §5).  The stem is
 * generalized so every artifact's tracked PDF survives the purge and the prune
 * — with one artifact the accepted names are the ones they always were.
 */
const VERSIONED_PDF = /^[A-Za-z0-9][A-Za-z0-9_-]*-v\d+\.\d+\.\d+\.pdf$/;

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
 * Remove the versioned PDFs of earlier releases, keeping the CURRENT version
 * of every artifact (`{build/<output>-v<version>.pdf}`, multi-artifact build
 * spec §6) together with the current merged edition
 * (`build/merged-v<version>.pdf`) when the declaration asks for one (§2d).
 * Called AFTER a successful swap, never before the render: deleting the
 * versioned PDF first is what used to leave a tracked document missing
 * whenever the compile failed.  `keep` accepts one name or the whole set.
 */
export function cleanupOldVersions(buildDir: string, keep: string | string[] = []): void {
  if (!existsSync(buildDir)) {
    mkdirSync(buildDir, { recursive: true });
    return;
  }
  const kept = new Set(Array.isArray(keep) ? keep : [keep]);

  const oldPdfs = readdirSync(buildDir).filter(
    f => VERSIONED_PDF.test(f) && !kept.has(f)
  );

  if (oldPdfs.length > 0) {
    console.log(`\n🧹 Cleaning up ${oldPdfs.length} old PDF version(s)...`);
    for (const pdf of oldPdfs) {
      console.log(`  ✓ Removed ${pdf}`);
      rmSync(join(buildDir, pdf), { force: true });
    }
  }
}

/** The current versioned PDF name of every resolved artifact — plus the
 * current merged edition of a multi-artifact release (spec §2d), so
 * `build:cleanup` prunes exactly what the build itself keeps. */
function keepSet(artifacts: ArtifactConfig[], version: string): string[] {
  return [
    ...artifacts.map((artifact) => `${artifact.output}-v${version}.pdf`),
    ...(artifacts.length > 1 ? [`${MERGED_OUTPUT}-v${version}.pdf`] : []),
  ];
}

/**
 * Leave `buildDir` holding exactly the current release: the intermediates and
 * staging files gone, every versioned PDF except the CURRENT one of each
 * artifact removed.  The same two purges the build runs itself, composed for
 * on-demand use after a failed render or before a release.  Callers that do
 * not pass the resolved list (a fixture with no declaration) keep exactly the
 * pre-multi-artifact behaviour: the transition default's single PDF.  A
 * removed versioned PDF that was TRACKED shows up as a deletion in `git
 * status`; that is the family's model (one published PDF per artifact lives in
 * the repository), and committing the deletion is the caller's decision.
 */
export function cleanBuildDir(buildDir: string, version: string, artifacts?: ArtifactConfig[]): void {
  cleanBuildIntermediates(buildDir);
  const keep = artifacts === undefined
    ? `${TRANSITION_DEFAULT_OUTPUT}-v${version}.pdf`
    : keepSet(artifacts, version);
  cleanupOldVersions(buildDir, keep);
}

/**
 * The files `pnpm run build` derives from the sources.  They carry no data of
 * their own, so a tracked one showing as dirty is, in practice, the residue of
 * an incomplete release — the state `resetGeneratedFiles` exists to clear.
 */
export const GENERATED_RELEASE_FILES = ['.zenodo.json', 'CITATION.cff', 'checksums.txt'];

/**
 * Reset the derived release files to their COMMITTED state, scoped to this
 * exact path list — never a repository-wide checkout.  Only files git reports
 * as tracked-and-dirty are touched; an untracked file has no committed state
 * to return to and is skipped.  Two `git` invocations, no dependency: the
 * porcelain status decides *what* to reset, `git restore --source=HEAD
 * --staged --worktree` does it for both index and worktree.
 */
export function resetGeneratedFiles(
  files: string[] = GENERATED_RELEASE_FILES,
  cwd = '.'
): string[] {
  const git = (args: string[]): ReturnType<typeof spawnSync> =>
    spawnSync('git', ['-c', 'core.fileMode=false', ...args], { cwd, encoding: 'utf8' });

  const status = git(['status', '--porcelain', '--', ...files]);
  if (status.status !== 0) {
    throw new Error(`git status failed: ${String(status.stderr).trim()}`);
  }
  const dirty = String(status.stdout)
    .split('\n')
    .filter(line => line.trim() !== '' && !line.startsWith('??'))
    .map(line => line.slice(3));
  if (dirty.length === 0) return [];

  const restore = git(['restore', '--source=HEAD', '--staged', '--worktree', '--', ...dirty]);
  if (restore.status !== 0) {
    throw new Error(`git restore failed: ${String(restore.stderr).trim()}`);
  }
  return dirty;
}

/**
 * The full on-demand cleanup behind `pnpm run build:cleanup`: the build
 * directory purged to the current release, the derived release files reset to
 * their committed state.  The build process itself never calls this — it
 * WRITES those files; it only imports the granular build-directory verbs above.
 */
export function runBuildCleanup(options: {
  version: string;
  buildDir?: string;
  files?: string[];
  artifacts?: ArtifactConfig[];
}): void {
  const { version, buildDir = 'build', files = GENERATED_RELEASE_FILES, artifacts } = options;
  cleanBuildDir(buildDir, version, artifacts);
  const reset = resetGeneratedFiles(files);
  if (reset.length > 0) {
    console.log(`  ✓ Reset ${reset.join(', ')} to the committed state.`);
  } else {
    console.log('  ✓ Derived release files already at the committed state.');
  }
}

function main(): void {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string } & PackageJsonLike;
  // The keep set is the declaration, not a literal: every resolved artifact's
  // current PDF survives the purge (spec §6).
  const artifacts = resolveArtifacts(pkg);
  console.log(
    `🧹 build:cleanup — build/ purged to ${keepSet(artifacts, pkg.version).join(', ')}; ` +
      `derived release files (${GENERATED_RELEASE_FILES.join(', ')}) reset to their committed state`
  );
  runBuildCleanup({ version: pkg.version, artifacts });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
