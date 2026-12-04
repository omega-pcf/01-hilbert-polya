import { createHash } from 'crypto';
import { readFileSync, readdirSync, type Dirent } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';

/**
 * Deterministic build epoch and development identifier.
 *
 * EPOCH: the time of the LAST COMMIT that touched the render's sources -
 * `git log -1 --format=%ct -- <the sorted source set>` - i.e. the date of the
 * last change to the document, not an arbitrary date and not the wall clock.
 * The sources are `sourceTex` plus, recursively under `src/`, every `.tex`,
 * `.cls`, `.sty` and `.bib` file: the same ordered set that feeds the digest
 * below. Restricting the query to THAT set is what closes the build loop: a
 * commit that only lands artifacts (`build/`, `checksums.txt`, `CITATION.cff`,
 * `.zenodo.json`, `README.md`) is invisible here, so the PDF committed by it
 * prints the date of the last SOURCE change and the next build prints the same
 * date - it converges. A HEAD-wide `git log -1` instead prints, in the artifact
 * it records, the commit BEFORE that artifact's own commit, and the next build
 * (HEAD moved by the artifact commit) prints a different date forever.
 *
 * DEV ID: first DEV_ID_LENGTH hex characters of a SHA-256 over the CONTENT of
 * the same source set. The identifier names the state of the tree, not a
 * commit: the same tree yields the same id before and after the commit that
 * records it. `-dirty` compares the WORKING-TREE digest against the digest of
 * the same source set as recorded at HEAD: content against content, never a
 * `git status` string that any touched file could flip.
 *
 *   epoch  = git log -1 --format=%ct -- <sources sorted by path>
 *   digest = SHA-256( concat, over the same sources sorted by path, of
 *                     "<path> NUL <sha256 of the file bytes> LF" )
 *   dev id = first DEV_ID_LENGTH hex characters of digest
 *
 * Paths are sorted explicitly so neither value depends on readdir order, and
 * the tree is walked from a fixed root rather than from a glob.
 *
 * FALLBACK: when git is unavailable or the source set has no history (a fresh
 * repository, a tree copied without `.git`), the epoch falls back to the
 * content digest mapped into the fixed window below - the pre-2026-12-03
 * behaviour - and the fallback is reported on stderr so a reproducibility run
 * can see which construction produced the stamp. With BASE =
 * 2025-01-01T00:00:00Z and a two-year window that fallback always lands inside
 * 2025-2026.
 *
 * Precedence: an explicit SOURCE_DATE_EPOCH in the environment (CI, an
 * auditable reproduction run) wins over both; the development identifier never
 * reads the environment.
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

/**
 * Commit time (seconds since the epoch) of the most recent commit that touched
 * any file of the render's SOURCE set, or `null` when git is unavailable or
 * that set carries no history.
 *
 * The pathspec is exactly `sourceFiles(sourceTex)` - the same ordered list the
 * digest fingerprints - so a commit that only lands artifacts cannot move the
 * stamp and the build converges (see the header comment for the loop it
 * closes). Paths are passed after `--`, so none can be read as a revision.
 */
export function getSourceCommitEpoch(opts: { sourceTex?: string } = {}): number | null {
  const sourceTex = opts.sourceTex ?? 'main.tex';
  const files = sourceFiles(sourceTex);
  const result = spawnSync('git', ['log', '-1', '--format=%ct', '--', ...files], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) return null;
  const stamp = (result.stdout ?? '').trim();
  if (!/^\d+$/.test(stamp)) return null;
  return parseInt(stamp, 10);
}

/**
 * The epoch that stamps the PDF and the page-1 "Last modified" date.
 *
 * Order: an explicit `SOURCE_DATE_EPOCH` in the environment (CI, an auditable
 * reproduction run), then the last commit that touched the sources, and only
 * when neither exists the content digest mapped into the fixed window - the
 * fallback is reported on stderr so a run can tell which construction produced
 * the stamp.
 */
export function getSourceEpoch(opts: { sourceTex?: string; sourceTexBytes?: string } = {}): number {
  const external = process.env.SOURCE_DATE_EPOCH;
  if (external && /^\d+$/.test(external)) return parseInt(external, 10);

  const commitEpoch = getSourceCommitEpoch(opts);
  if (commitEpoch !== null) return commitEpoch;

  console.warn(
    '⚠️  build epoch: the source set has no commit history (or git is unavailable); ' +
      'falling back to the content digest window. Set SOURCE_DATE_EPOCH to pin the stamp.'
  );
  const digest = getSourceDigest(opts);
  const hash = BigInt('0x' + digest);
  return EPOCH_BASE + Number(hash % BigInt(EPOCH_WINDOW));
}