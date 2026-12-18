import { compileFromFile } from 'json-schema-to-typescript';
import { writeFileSync, readFileSync } from 'fs';
import { join } from 'path';

async function generate() {
  console.log('Generating authoritative types from official schemas...');

  const cffSchemaPath = 'scripts/schemas/cff-schema.json';
  const zenodoSchemaPath = 'scripts/schemas/zenodo-schema.json';
  const packageMetadataSchemaPath = 'scripts/schemas/package-metadata.schema.json';
  const packageArtifactsSchemaPath = 'scripts/schemas/package-artifacts.schema.json';
  const outputPath = 'scripts/types.ts';

  try {
    // 1. Generate CFF types
    console.log(`  Processing ${cffSchemaPath}...`);
    const cffTypes = await compileFromFile(cffSchemaPath, {
      bannerComment: '/* eslint-disable */\n/** This file was automatically generated from official JSON schemas. DO NOT MODIFY BY HAND. **/',
      style: { singleQuote: true },
      unreachableDefinitions: true
    });

    // 2. Generate Zenodo types
    console.log(`  Processing ${zenodoSchemaPath}...`);
    const zenodoTypes = await compileFromFile(zenodoSchemaPath, {
      bannerComment: '',
      style: { singleQuote: true },
      unreachableDefinitions: true
    });

    // 3. Generate package.json metadata types (SPEC-006 §4.2 — the raw
    // identity block; hand-edited, schema-gated, projected into the CFF).
    console.log(`  Processing ${packageMetadataSchemaPath}...`);
    const packageMetadataTypes = await compileFromFile(packageMetadataSchemaPath, {
      bannerComment: '',
      style: { singleQuote: true },
      unreachableDefinitions: true
    });

    // 3b. Generate the artifacts declaration type (multi-artifact build spec §2/§3).
    console.log(`  Processing ${packageArtifactsSchemaPath}...`);
    const packageArtifactsTypes = await compileFromFile(packageArtifactsSchemaPath, {
      bannerComment: '',
      style: { singleQuote: true },
      unreachableDefinitions: true
    });

    // 4. Combine and add CiteStyle/CSL imports
    const finalContent = [
      cffTypes,
      '\n// --- Zenodo Types ---\n',
      zenodoTypes,
      '\n// --- package.json metadata (SPEC-006 §4.2) ---\n',
      packageMetadataTypes,
      '\n// --- package.json artifacts (multi-artifact build spec §2) ---\n',
      packageArtifactsTypes,
      '\n// --- Manual Extensions & Citestyle Integration ---\n',
      "import type { CslItem } from '@citestyle/types';",
      'export type { CslItem };',
      '',
      '/** Helper to ensure our mapping is type-safe */',
      'export interface CitationMetadataState {',
      '  version: string;',
      '  csl: CslItem[];',
      '}',
      // Hand-written tail: build.ts, compile.ts and checksums.ts import
      // ReleaseConfig from this file, so regenerating must keep it.
      // Multi-artifact build spec §3: the legacy single-artifact fields
      // (sourceTex/outputPdf) are gone - callers derive them from the
      // resolved artifact list (primaryArtifact), so no caller can bypass it.
      '/**',
      ' * Configuration for the release build.',
      ' */',
      'export interface ReleaseConfig {',
      '  version: string;',
      '  buildDir: string;',
      '  checksumsFile: string;',
      '  /** Resolved, ordered artifact list (package.json `artifacts`, or the `main.tex` default). */',
      '  artifacts: ArtifactConfig[];',
      '}',
      ''
    ].join('\n');

    writeFileSync(outputPath, finalContent);
    console.log(`  ✓ Types generated and saved to ${outputPath}`);
  } catch (error) {
    console.error('  [Error] Failed to generate types:', error);
    process.exit(1);
  }
}

generate();
