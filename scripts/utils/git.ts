import { createHash } from 'crypto';
import { readFileSync, readdirSync, type Dirent } from 'fs';
import { join } from 'path';

/**
 * Deterministic build epoch, derived from the CONTENT of the sources.
 *
 * Why not the HEAD: the PDF embeds a creation/modification timestamp, so a
 * stamp taken from `git log -1 --pretty=%ct` made the build deterministic at a
 * FIXED HEAD but not idempotent across commits - committing the sources
 * changed the HEAD, and the next rebuild produced different bytes for an
 * unchanged source tree. A stamp taken from the sources themselves removes the
 * HEAD, the mtime and the directory-read order from the input set: the same
 * sources give the same epoch, hence the same PDF, before and after the commit
 * that records them.
 *
 * Formula (BASE and WINDOW are the constants below):
 *
 *   digest = SHA-256( concat, over the sources sorted by path, of
 *                     "<path> NUL <sha256 of the file bytes> LF" )
 *   epoch  = BASE + ( int(digest) mod WINDOW )
 *
 * The sources are the committed `sourceTex` plus, recursively under `src/`,
 * every `.tex`, `.cls`, `.sty` and `.bib` file - the text that enters the
 * render. Paths are sorted explicitly so the digest never depends on
 * readdir order, and the tree is walked from a fixed root rather than from a
 * glob.
 *
 * The printed "Last modified" date is therefore a deterministic function of
 * the sources, not the wall clock; with BASE = 2025-01-01T00:00:00Z and a
 * two-year window it always falls inside 2025-2026.
 *
 * Precedence: an explicit SOURCE_DATE_EPOCH in the environment (CI, an
 * auditable reproduction run) wins over the derived value.
 */
export const EPOCH_BASE = 1735689600; // 2025-01-01T00:00:00Z
export const EPOCH_WINDOW = 63072000; // 2 * 365 days -> 2025-01-01 .. 2026-12-31

const SOURCE_EXTENSIONS = ['.tex', '.cls', '.sty', '.bib'];
const SOURCE_DIRS = ['src'];

/** Every source file of the render, sorted by path. */
export function sourceFiles(sourceTex: string): string[] {
  const files: string[] = [sourceTex];

  const walk = (dir: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // an absent optional directory contributes nothing
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) files.push(path);
    }
  };

  for (const dir of SOURCE_DIRS) walk(dir);
  return files.sort();
}

/**
 * @param opts.sourceTex        the entry point (default `main.tex`).
 * @param opts.sourceTexBytes   the committed bytes of `sourceTex`, when the
 *   caller is about to rewrite that file in place for the render (the build
 *   injects the development version token); passing them keeps the epoch
 *   derived from the committed source and not from the temporary rewrite.
 */
export function getSourceEpoch(opts: { sourceTex?: string; sourceTexBytes?: string } = {}): number {
  const external = process.env.SOURCE_DATE_EPOCH;
  if (external && /^\d+$/.test(external)) return parseInt(external, 10);

  const sourceTex = opts.sourceTex ?? 'main.tex';
  const digest = createHash('sha256');

  for (const file of sourceFiles(sourceTex)) {
    const bytes =
      file === sourceTex && opts.sourceTexBytes !== undefined
        ? Buffer.from(opts.sourceTexBytes, 'utf8')
        : readFileSync(file);
    digest.update(file);
    digest.update('\0');
    digest.update(createHash('sha256').update(bytes).digest('hex'));
    digest.update('\n');
  }

  const hash = BigInt('0x' + digest.digest('hex'));
  return EPOCH_BASE + Number(hash % BigInt(EPOCH_WINDOW));
}