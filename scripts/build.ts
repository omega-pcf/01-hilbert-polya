#!/usr/bin/env tsx
import { readFileSync, writeFileSync } from 'fs';
import { basename } from 'path';
import { syncCitationMetadata } from './tasks/citation.js';
import { syncSelfCitations, injectDevVersion } from './tasks/selfcitations.js';
import { syncCounts } from './tasks/counts.js';
import { cleanBuildIntermediates, cleanupOldVersions } from './tasks/cleanup.js';
import { compilePDF } from './tasks/compile.js';
import { generateChecksums } from './tasks/checksums.js';
import { getSourceEpoch } from './utils/git.js';
import type { ReleaseConfig } from './types.js';

function createReleaseConfig(version: string): ReleaseConfig {
  return {
    version,
    buildDir: 'build',
    sourceTex: 'main.tex',
    outputPdf: `build/document-v${version}.pdf`,
    checksumsFile: 'checksums.txt',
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
    // document-v*.pdf` is tracked, and a failed compile must leave it exactly
    // as committed.  Old versions are pruned only after a successful swap.
    cleanBuildIntermediates(config.buildDir);
    syncCitationMetadata(config.version);
    syncSelfCitations();
    // The counts the manuscript prints are measured, not typed: bring the
    // marked regions of main.tex (and the living documents) up to date with
    // the working tree before the render, so the PDF cannot print a stale
    // number (scripts/tasks/counts.ts).
    syncCounts();

    // SPEC-004 §2 (amended 2026-11-20): the committed main.tex keeps the clean
    // `vX.Y.Z` token; the development form lives only in the rendered PDF.
    // Inject -> render -> restore, and the restore comes from the bytes read
    // here, never from `git checkout`, so a failing compile cannot leave a
    // suffixed token behind.
    const originalTex = readFileSync(config.sourceTex, 'utf8');
    // The epoch is derived from the CONTENT of the sources (scripts/utils/git.ts),
    // so committing the tree cannot move it.  It is computed from the COMMITTED
    // main.tex bytes, before the development token is injected below: the
    // injected token carries the short sha, and hashing it would put the HEAD
    // back into the stamp.
    const epoch = getSourceEpoch({ sourceTex: config.sourceTex, sourceTexBytes: originalTex });
    writeFileSync(config.sourceTex, injectDevVersion(originalTex, process.argv[2]));
    try {
      compilePDF(config, epoch);
    } finally {
      writeFileSync(config.sourceTex, originalTex);
    }
    // Only now that the new document is swapped into place do the earlier
    // versions go: the prune can never take the tracked artifact with it.
    cleanupOldVersions(config.buildDir, basename(config.outputPdf));
    generateChecksums(config);

    console.log(`\n✅ Build completed successfully for v${version}\n`);
    console.log(`Generated files:`);
    console.log(`  - ${config.outputPdf}`);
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

