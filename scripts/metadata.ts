#!/usr/bin/env tsx
/**
 * Metadata-only entry point (SPEC-006 §7, Phase 0).
 *
 * Regenerates every metadata payload — CITATION.cff, .zenodo.json and
 * src/bibliography.bib — from the two raw files without touching the LaTeX
 * toolchain, so CI (and the deposit adapters of later phases) can render
 * payloads from a checkout that has no TeX installed.  It runs exactly the
 * metadata half of `pnpm run build`: the same `syncCitationMetadata` build.ts
 * calls, so a payload produced here is byte-identical to the one a release
 * commits.
 *
 * Not run here: `syncCounts` (measurements need pytest/Lean) and the render
 * itself — both live in `pnpm run build` and neither is a deposit input.
 */
import { readFileSync } from 'fs';
import { syncCitationMetadata } from './tasks/citation.js';

function main(): void {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  syncCitationMetadata(pkg.version);
}

main();
