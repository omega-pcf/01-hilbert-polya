#!/usr/bin/env tsx
/**
 * `after:release` guard: the published assets must be the tag's artifacts.
 *
 * release-it uploads `build/document-v*.pdf` from the WORKING TREE at upload
 * time.  A rebuild landing while the GitHub step is still running — a slow
 * push, a concurrent build — replaces the file the upload ships: 04-mersenne-cr
 * v0.5.0 published `v0.5.0-dev@<id>-dirty` this way on 2026-12-04 while the tag
 * itself carried the clean `v0.5.0`.  The guard compares, locally and without
 * any network access, the on-disk PDF against the checksums the TAG records,
 * and fails the release with the re-upload recipe on divergence.
 *
 * Run: `pnpm exec tsx scripts/tasks/verify-release.ts <version>` (after:release).
 */
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';

export interface ArtifactFacts {
  version: string;
  /** sha256 of `build/document-v<version>.pdf` as it sits on disk now. */
  diskPdfSha: string;
  /** the whole `git show v<version>:checksums.txt` payload. */
  tagChecksums: string;
  /** the whole working-tree `checksums.txt` payload. */
  diskChecksums: string;
}

/** The sha256 token of a `sha256sum` line (`<sha>  <path>`). */
function lineSha(checksums: string): string {
  return checksums.trim().split(/\s+/)[0] ?? '';
}

/**
 * Pure comparison: which of the two local facts disagree with the tag.  Empty
 * means the artifact on disk is the artifact the tag names — the bytes the
 * release uploaded, or a rebuild that reproduced them byte for byte.
 */
export function releaseArtifactProblems(f: ArtifactFacts): string[] {
  const problems: string[] = [];
  const tagSha = lineSha(f.tagChecksums);
  if (!/^[0-9a-f]{64}$/.test(tagSha)) {
    problems.push(`the tag's checksums.txt carries no sha256 (got "${tagSha.slice(0, 20)}")`);
    return problems;
  }
  if (f.diskPdfSha !== tagSha) {
    problems.push(
      `the on-disk PDF (${f.diskPdfSha.slice(0, 12)}…) is not the tag's artifact ` +
        `(${tagSha.slice(0, 12)}…) — it was rebuilt after the release render`
    );
  }
  if (lineSha(f.diskChecksums) !== tagSha) {
    problems.push(
      `the working-tree checksums.txt (${lineSha(f.diskChecksums).slice(0, 12)}…) ` +
        `differs from the tag's (${tagSha.slice(0, 12)}…)`
    );
  }
  return problems;
}

export function reuploadRecipe(tag: string, pdf: string): string {
  return [
    `  git show ${tag}:${pdf} > /tmp/${pdf.split('/').pop()}`,
    `  git show ${tag}:checksums.txt > /tmp/checksums.txt`,
    `  gh release upload ${tag} /tmp/${pdf.split('/').pop()} /tmp/checksums.txt --clobber`,
  ].join('\n');
}

function main(): void {
  const version = process.argv[2];
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('usage: verify-release.ts <version>   (a clean X.Y.Z)');
    process.exit(2);
  }
  const tag = `v${version}`;
  const pdf = `build/document-v${version}.pdf`;
  let tagChecksums: string;
  try {
    tagChecksums = execFileSync('git', ['show', `${tag}:checksums.txt`], { encoding: 'utf8' });
  } catch {
    // `release:dry-run` walks the release without tagging: there is no tag to
    // compare against yet, and nothing was uploaded either. Say so loudly and
    // pass — the guard only has a claim once the tag exists.
    console.log(`· release artifact guard skipped: ${tag} does not exist (dry run?)`);
    return;
  }
  const diskPdfSha = createHash('sha256').update(readFileSync(pdf)).digest('hex');
  const diskChecksums = readFileSync('checksums.txt', 'utf8');
  const problems = releaseArtifactProblems({ version, diskPdfSha, tagChecksums, diskChecksums });
  if (problems.length > 0) {
    console.error(`✗ release artifact guard (${tag}):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('\nThe published asset may be a post-render rebuild. The tag is the release — re-upload it:');
    console.error(reuploadRecipe(tag, pdf));
    process.exit(1);
  }
  console.log(`✓ release artifact guard: ${pdf} matches ${tag} (sha256 ${diskPdfSha.slice(0, 12)}…)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
