import { createHash } from 'crypto';
import { readFileSync, readdirSync, type Dirent } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';

/**
 * Deterministic build epoch and development identifier, both derived from the
 * CONTENT of the sources.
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
 *   dev id = first DEV_ID_LENGTH hex characters of the same digest
 *
 * The sources are the committed `sourceTex` plus, recursively under `src/`,
 * every `.tex`, `.cls`, `.sty` and `.bib` file - the text that enters the
 * render. Paths are sorted explicitly so the digest never depends on
 * readdir order, and the tree is walked from a fixed root rather than from a
 * glob.
 *
 * The same digest names the DEVELOPMENT build (SPEC-004 §2 as amended
 * 2026-12-02): `vX.Y.Z-dev@<id>` prints the digest's first DEV_ID_LENGTH hex,
 * so the id derives from the source content, not from the commit - the same
 * tree yields the same id before and after the commit that records it, and the
 * epoch and the id move together by construction (one digest, two
 * projections). `-dirty` compares the WORKING-TREE digest against the digest
 * of the same source set as recorded at HEAD: content against content, never a
 * `git status` string that any touched file could flip.
 *
 * The printed "Last modified" date is therefore a deterministic function of
 * the sources, not the wall clock; with BASE = 2025-01-01T00:00:00Z and a
 * two-year window it always falls inside 2025-2026.
 *
 * Precedence: an explicit SOURCE_DATE_EPOCH in the environment (CI, an
 * auditable reproduction run) wins over the derived value of the EPOCH; the
 * development identifier never reads the environment.
 */
export const EPOCH_BASE = 1735689600; // 2025-01-01T00:00:00Z
export const EPOCH_WINDOW = 63072000; // 2 * 365 days -> 2025-01-01 .. 2026-12-31

/** Hex characters of the content digest printed as the development identifier. */
export const DEV_ID_LENGTH = 7;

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

/** One hash over `<path> NUL <sha256 of the bytes> LF`, paths already sorted. */
function fingerprint(pairs: Array<[string, Buffer]>): string {
  const digest = createHash('sha256');
  for (const [path, bytes] of pairs) {
    digest.update(path);
    digest.update('\0');
    digest.update(createHash('sha256').update(bytes).digest('hex'));
    digest.update('\n');
  }
  return digest.digest('hex');
}

/**
 * SHA-256 of the source tree in the WORKING DIRECTORY - the epoch's own
 * digest, exposed because the development identifier is its leading hex.
 *
 * @param opts.sourceTex        the entry point (default `main.tex`).
 * @param opts.sourceTexBytes   the committed bytes of `sourceTex`, when the
 *   caller is about to rewrite that file in place for the render (the build
 *   injects the development version token); passing them keeps the digest
 *   derived from the committed source and not from the temporary rewrite.
 */
export function getSourceDigest(opts: { sourceTex?: string; sourceTexBytes?: string } = {}): string {
  const sourceTex = opts.sourceTex ?? 'main.tex';
  const pairs: Array<[string, Buffer]> = sourceFiles(sourceTex).map((file) => {
    const bytes =
      file === sourceTex && opts.sourceTexBytes !== undefined
        ? Buffer.from(opts.sourceTexBytes, 'utf8')
        : readFileSync(file);
    return [file, bytes] as [string, Buffer];
  });
  return fingerprint(pairs);
}

/** The source paths recorded at HEAD: the same roots and extensions as the walk. */
function headSourceFiles(sourceTex: string): string[] {
  const listed = spawnSync('git', ['ls-tree', '-r', '-z', '--name-only', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error('git ls-tree HEAD failed');

  return listed.stdout
    .split('\0')
    .filter((path) => path.length > 0)
    .filter(
      (path) =>
        path === sourceTex ||
        (SOURCE_DIRS.some((dir) => path.startsWith(`${dir}/`)) &&
          SOURCE_EXTENSIONS.some((ext) => path.endsWith(ext)))
    )
    .sort();
}

/**
 * SHA-256 of the same source set as recorded at HEAD, or `null` when HEAD
 * carries no such tree (a fresh repository).
 *
 * The bytes come from `git show HEAD:<path>`, so the comparison is CONTENT
 * against CONTENT: an unchanged tree hashes identically no matter which commit
 * records it, which is the property the development identifier rests on.
 */
export function getHeadSourceDigest(opts: { sourceTex?: string } = {}): string | null {
  const sourceTex = opts.sourceTex ?? 'main.tex';
  let paths: string[];
  try {
    paths = headSourceFiles(sourceTex);
  } catch {
    return null;
  }

  const pairs: Array<[string, Buffer]> = [];
  for (const path of paths) {
    const blob = spawnSync('git', ['show', `HEAD:${path}`], { maxBuffer: 64 * 1024 * 1024 });
    if (blob.status !== 0) return null;
    pairs.push([path, blob.stdout]);
  }
  return fingerprint(pairs);
}

/**
 * Does the render's source set in the working tree differ from HEAD?
 *
 * True when a source file was edited, added or deleted and the change is not
 * recorded yet - and false for a change outside the render (a README or a
 * script alone does not dirty the identifier, because it does not reach the
 * PDF). Callers that already computed the working-tree digest pass it in.
 */
export function isSourceTreeDirty(opts: {
  sourceTex?: string;
  workTreeDigest?: string;
} = {}): boolean {
  const headDigest = getHeadSourceDigest(opts);
  if (headDigest === null) return true;
  const workTreeDigest = opts.workTreeDigest ?? getSourceDigest({ sourceTex: opts.sourceTex });
  return workTreeDigest !== headDigest;
}

export function getSourceEpoch(opts: { sourceTex?: string; sourceTexBytes?: string } = {}): number {
  const external = process.env.SOURCE_DATE_EPOCH;
  if (external && /^\d+$/.test(external)) return parseInt(external, 10);

  const digest = getSourceDigest(opts);
  const hash = BigInt('0x' + digest);
  return EPOCH_BASE + Number(hash % BigInt(EPOCH_WINDOW));
}