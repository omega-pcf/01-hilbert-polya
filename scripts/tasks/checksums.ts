import { execSync } from 'child_process';
import { writeFileSync, existsSync } from 'fs';
import { artifactOutputPdf } from '../utils/artifacts.js';
import { mergedOutputPdf } from './merge.js';
import type { ReleaseConfig } from '../types.js';

/**
 * ONE `checksums.txt` with one `sha256sum` row per artifact PDF (multi-artifact
 * build spec §6 — one row today, N rows once the array is declared; the file
 * format already tolerates N rows), plus the row of the merged n+1 artifact
 * when the declaration asks for one (spec §2d).  The rows follow the
 * declaration order with the merged edition last, so the file is as
 * deterministic as the artifact list itself.
 */
export function generateChecksums(config: ReleaseConfig): void {
  const { checksumsFile, artifacts } = config;
  const pdfs = artifacts.map((artifact) => artifactOutputPdf(config, artifact));
  if (artifacts.length > 1) pdfs.push(mergedOutputPdf(config));

  for (const pdf of pdfs) {
    if (!existsSync(pdf)) {
      throw new Error(`PDF file not found: ${pdf}`);
    }
  }

  const hash = execSync(`sha256sum ${pdfs.join(' ')}`, { encoding: 'utf8' });
  writeFileSync(checksumsFile, hash);
  console.log(`✓ Generated ${checksumsFile} (${pdfs.length} row(s))`);
}
