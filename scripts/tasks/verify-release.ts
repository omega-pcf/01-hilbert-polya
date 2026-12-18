#!/usr/bin/env tsx
/**
 * `after:release` guard: the published assets must be the tag's artifacts.
 *
 * release-it uploads every `build/<output>-v*.pdf` of the resolved artifact
 * list (plus `checksums.txt`) from the WORKING TREE at upload time.  A rebuild
 * landing while the GitHub step is still running — a slow push, a concurrent
 * build — replaces the file the upload ships: 04-mersenne-cr v0.5.0 published
 * `v0.5.0-dev@<id>-dirty` this way on 2026-12-04 while the tag itself carried
 * the clean `v0.5.0`.  The guard compares, locally and without any network
 * access, EVERY on-disk PDF and the working-tree `checksums.txt` against the
 * rows the TAG records (multi-artifact build spec §6), and fails the release
 * with the re-upload recipe on divergence.
 *
 * Run: `pnpm exec tsx scripts/tasks/verify-release.ts <version>` (after:release).
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';
import { artifactOutputPdf, resolveArtifacts } from '../utils/artifacts.js';
import { mergedOutputPdf } from './merge.js';
import type { PackageJsonLike } from '../utils/artifacts.js';

export interface ArtifactFacts {
  version: string;
  /** sha256 of every artifact PDF as it sits on disk now, keyed by the path checksums.txt names. */
  diskPdfShas: Record<string, string>;
  /** the whole `git show v<version>:checksums.txt` payload. */
  tagChecksums: string;
  /** the whole working-tree `checksums.txt` payload. */
  diskChecksums: string;
}

/** One `<sha>  <path>` line of a sha256sum payload. */
export interface ChecksumRow {
  sha: string;
  path: string;
}

/**
 * The rows of a checksums payload, in file order.  The file already tolerates
 * N rows (one per artifact PDF), so every comparison below is row by row.
 */
export function checksumRows(checksums: string): ChecksumRow[] {
  const rows: ChecksumRow[] = [];
  for (const line of checksums.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const parts = trimmed.split(/\s+/);
    rows.push({ sha: parts[0] ?? '', path: parts.slice(1).join(' ') });
  }
  return rows;
}

/** The sha256 token of the FIRST `sha256sum` line (`<sha>  <path>`). */
function lineSha(checksums: string): string {
  return checksums.trim().split(/\s+/)[0] ?? '';
}

/**
 * Pure comparison: which of the local facts disagree with the tag.  Empty
 * means every artifact on disk is the artifact the tag names — the bytes the
 * release uploaded, or a rebuild that reproduced them byte for byte — and the
 * working-tree checksums.txt records exactly those rows.
 */
export function releaseArtifactProblems(f: ArtifactFacts): string[] {
  const problems: string[] = [];
  const tagRows = checksumRows(f.tagChecksums);
  const firstSha = lineSha(f.tagChecksums);
  if (!/^[0-9a-f]{64}$/.test(firstSha)) {
    problems.push(`the tag's checksums.txt carries no sha256 (got "${firstSha.slice(0, 20)}")`);
    return problems;
  }

  const diskRows = new Map(checksumRows(f.diskChecksums).map((row) => [row.path, row]));
  for (const row of tagRows) {
    const diskSha = f.diskPdfShas[row.path];
    if (diskSha === undefined) {
      problems.push(
        `the on-disk artifact ${row.path} is missing — the tag records it as (${row.sha.slice(0, 12)}…)`
      );
    } else if (diskSha !== row.sha) {
      problems.push(
        `the on-disk PDF (${row.path}: ${diskSha.slice(0, 12)}…) is not the tag's artifact ` +
          `(${row.sha.slice(0, 12)}…) — it was rebuilt after the release render`
      );
    }
    const workingRow = diskRows.get(row.path);
    if (workingRow === undefined) {
      problems.push(
        `the working-tree checksums.txt carries no row for ${row.path} (the tag records ${row.sha.slice(0, 12)}…)`
      );
    } else if (workingRow.sha !== row.sha) {
      problems.push(
        `the working-tree checksums.txt (${row.path}: ${workingRow.sha.slice(0, 12)}…) ` +
          `differs from the tag's (${row.sha.slice(0, 12)}…)`
      );
    }
  }
  return problems;
}

/** The recipe that re-uploads every artifact PDF of the tag, verbatim. */
export function reuploadRecipe(tag: string, pdfs: string[]): string {
  const locals = pdfs.map((pdf) => `/tmp/${pdf.split('/').pop()}`);
  return [
    ...pdfs.map((pdf, index) => `  git show ${tag}:${pdf} > ${locals[index]}`),
    `  git show ${tag}:checksums.txt > /tmp/checksums.txt`,
    `  gh release upload ${tag} ${locals.join(' ')} /tmp/checksums.txt --clobber`,
  ].join('\n');
}

/**
 * Every artifact PDF path of one DECLARATION (declaration order), plus the
 * merged n+1 edition when — and only when — the declaration asks for more
 * than one artifact.
 *
 * The rule is the one `generateChecksums` writes `checksums.txt` by
 * (scripts/tasks/checksums.ts) and `.release-it.ts` builds its asset globs
 * by (spec §2d/§6).  Without the merged row `diskPdfShas` never carries it,
 * so `releaseArtifactProblems` reports `build/merged-v*.pdf` as MISSING
 * although the file exists and matches the tag — aborting every
 * multi-artifact release in `after:release`, and leaving `reuploadRecipe`
 * without the asset it must re-upload.
 *
 * Pure: it takes the already-resolved list, so the rule itself is testable
 * without a repository on disk (scripts/tests/release-config.test.ts).
 */
export function releaseArtifactPdfsFrom(
  artifacts: PackageJsonLike['artifacts'],
  version: string
): string[] {
  const config = { buildDir: 'build', version };
  const list = artifacts ?? [];
  const pdfs = list.map((artifact) => artifactOutputPdf(config, artifact));
  if (list.length > 1) pdfs.push(mergedOutputPdf(config));
  return pdfs;
}

/** The release's PDFs, resolved from the working tree's package.json. */
export function releaseArtifactPdfs(pkg: PackageJsonLike, version: string): string[] {
  return releaseArtifactPdfsFrom(resolveArtifacts(pkg), version);
}

/** The release's PDFs of THIS working tree (what `main()` walks). */
function artifactPdfs(version: string): string[] {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJsonLike & { version?: string };
  return releaseArtifactPdfs(pkg, version);
}

function main(): void {
  const version = process.argv[2];
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('usage: verify-release.ts <version>   (a clean X.Y.Z)');
    process.exit(2);
  }
  const tag = `v${version}`;
  const pdfs = artifactPdfs(version);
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
  // Every row of the tag's checksums.txt is compared against the bytes on
  // disk; an absent PDF becomes a problem instead of an exception, so the
  // guard names what is missing rather than dying in readFileSync.
  const diskPdfShas: Record<string, string> = {};
  for (const pdf of pdfs) {
    if (existsSync(pdf)) {
      diskPdfShas[pdf] = createHash('sha256').update(readFileSync(pdf)).digest('hex');
    }
  }
  const diskChecksums = readFileSync('checksums.txt', 'utf8');
  const problems = releaseArtifactProblems({ version, diskPdfShas, tagChecksums, diskChecksums });
  if (problems.length > 0) {
    console.error(`✗ release artifact guard (${tag}):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('\nThe published asset may be a post-render rebuild. The tag is the release — re-upload it:');
    console.error(reuploadRecipe(tag, pdfs));
    process.exit(1);
  }
  console.log(
    `✓ release artifact guard: ${pdfs.join(', ')} matches ${tag} ` +
      `(sha256 ${lineSha(tagChecksums).slice(0, 12)}…)`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
