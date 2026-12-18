#!/usr/bin/env tsx
import { readFileSync, writeFileSync } from 'fs';
import { syncCitationMetadata } from './tasks/citation.js';
import { syncSelfCitations, injectDevVersion } from './tasks/selfcitations.js';
import { syncCounts } from './tasks/counts.js';
import { cleanBuildIntermediates, cleanupOldVersions } from './tasks/cleanup.js';
import { COMPILATION_ROUNDS, compilePDF } from './tasks/compile.js';
import { generateChecksums } from './tasks/checksums.js';
import { mergeArtifacts, mergedOutputPdf, MERGED_OUTPUT } from './tasks/merge.js';
import { getSourceEpoch } from './utils/git.js';
import { artifactOutputPdf, resolveArtifacts } from './utils/artifacts.js';
import type { ReleaseConfig } from './types.js';

/**
 * The release configuration, resolved from package.json: the top-level
 * `artifacts` array is the SINGLE declaration of what this repository renders
 * (spec §2), and `resolveArtifacts` returns the transition default when it is
 * absent, so a repository that has not declared an array still builds exactly
 * today's single `build/document-v<version>.pdf` (spec §5).
 */
function createReleaseConfig(version: string): ReleaseConfig {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  return {
    version,
    buildDir: 'build',
    checksumsFile: 'checksums.txt',
    artifacts: resolveArtifacts(pkg),
  };
}

async function main(): Promise<void> {
  // Get version from command line argument (provided by release-it) or package.json
  let version = process.argv[2];

  if (!version) {
    const packageJsonPath = new URL('../package.json', import.meta.url);
    const packageJson = JSON.parse(await import('fs').then(m => m.promises.readFile(packageJsonPath, 'utf8')));
    version = packageJson.version;
  }

  if (!version) {
    console.error('Error: Version not provided and not found in package.json');
    process.exit(1);
  }

  const config = createReleaseConfig(version);

  try {
    console.log(`\n🔨 Building release artifacts for v${version}...\n`);

    // Intermediates are purged before the render (stale hyperref .out files
    // break the next run), but the VERSIONED PDFs are preserved: `build/
    // <output>-v*.pdf` of every artifact is tracked, and a failed compile must
    // leave them exactly as committed.  Old versions are pruned only after a
    // successful swap.
    cleanBuildIntermediates(config.buildDir);
    syncCitationMetadata(config.version);
    syncSelfCitations();
    // The counts the manuscript prints are measured, not typed: bring the
    // marked regions of the artifact sources (and the living documents) up to
    // date with the working tree before the render, so no PDF can print a
    // stale number (scripts/tasks/counts.ts).
    syncCounts();

    // SPEC-004 §2 (amended 2026-11-20): the committed sources keep the clean
    // `vX.Y.Z` token; the development form lives only in the rendered PDF.
    // Inject -> render -> restore PER ARTIFACT (each source carries the family
    // version marker pair), and every restore comes from the bytes read HERE,
    // never from `git checkout`, so a failing compile cannot leave a suffixed
    // token behind in any source.
    const restored: Array<[string, string]> = [];
    const epochs = new Map<string, number>();
    try {
      for (const artifact of config.artifacts) {
        const original = readFileSync(artifact.source, 'utf8');
        restored.push([artifact.source, original]);
        // The epoch is derived from the CONTENT of the sources
        // (scripts/utils/git.ts), so committing the tree cannot move it.  It
        // is computed from the COMMITTED bytes of this artifact's own source,
        // before the development token is injected below: the injected token
        // carries the short id, and hashing it would put the HEAD back into
        // the stamp.  Each artifact gets ITS OWN epoch (spec §6): its
        // `Last modified:` and `-dev@<id>` follow its own sources only.
        epochs.set(
          artifact.source,
          getSourceEpoch({ artifact, artifacts: config.artifacts, sourceBytes: original })
        );
        writeFileSync(
          artifact.source,
          injectDevVersion(original, process.argv[2], {
            where: artifact.source,
            artifact,
            artifacts: config.artifacts,
          })
        );
      }

      // spec §4: exactly two rounds over the DECLARED ORDER.  latexmk converges
      // each document internally, so round 1 completes every artifact's own
      // label set and round 2 hands each one a complete peer `.aux` — the
      // cross-document `xr` cycle converges for two or N artifacts, and the
      // log gate of the final round proves it instead of assuming it.
      for (let round = 1; round <= COMPILATION_ROUNDS; round += 1) {
        for (const artifact of config.artifacts) {
          compilePDF(config, artifact, { round, epoch: epochs.get(artifact.source) });
        }
      }
    } finally {
      for (const [source, bytes] of restored) writeFileSync(source, bytes);
    }
    // Spec §2d: a repository that declares MORE THAN ONE artifact emits one
    // extra PDF — `build/merged-v<version>.pdf`, the sequential join of the
    // artifacts in declaration order.  It runs only now, after every
    // artifact's swap, and its own gates (two byte-identical merges, the
    // page sum, verifyPdf) all pass before the rename, so a failed merge
    // leaves the previously committed merged artifact untouched.
    if (config.artifacts.length > 1) mergeArtifacts(config);
    // Only now that the new documents are swapped into place do the earlier
    // versions go: the prune can never take a tracked artifact with it.  Every
    // artifact's current versioned PDF survives, and so does the current
    // merged edition when the declaration asks for one (spec §2d/§6).
    cleanupOldVersions(config.buildDir, [
      ...config.artifacts.map((artifact) => `${artifact.output}-v${config.version}.pdf`),
      ...(config.artifacts.length > 1 ? [`${MERGED_OUTPUT}-v${config.version}.pdf`] : []),
    ]);
    generateChecksums(config);

    console.log(`\n✅ Build completed successfully for v${version}\n`);
    console.log(`Generated files:`);
    for (const artifact of config.artifacts) {
      console.log(`  - ${artifactOutputPdf(config, artifact)}`);
    }
    if (config.artifacts.length > 1) console.log(`  - ${mergedOutputPdf(config)}`);
    console.log(`  - ${config.checksumsFile}`);
    console.log(`  - CITATION.cff (generated from package.json + citation.csl.json)`);
    console.log(`  - .zenodo.json (generated from the same release metadata)`);
    console.log(`  - README.md (self-citation regions regenerated)\n`);
  } catch (error) {
    console.error(`\n❌ Build failed:`, error);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
