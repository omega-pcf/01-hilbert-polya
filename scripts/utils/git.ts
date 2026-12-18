import { createHash } from 'crypto';
import { readFileSync, readdirSync, type Dirent } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';
import { TRANSITION_DEFAULT_ID, TRANSITION_DEFAULT_SOURCE } from './artifacts.js';

/**
 * Deterministic build epoch and development identifier — PER ARTIFACT
 * (multi-artifact build spec §6: the earlier "one epoch stamps the whole
 * release" rule is overturned, because it cross-restamped a document whose
 * own sources had not changed).
 *
 * EPOCH: the time of the LAST COMMIT that touched THIS artifact's sources -
 * `git log -1 --format=%ct -- <the sorted source set>` - i.e. the date of the
 * last change to that document, not an arbitrary date and not the wall clock.
 * The sources are the artifact's own tex file plus, recursively under `src/`,
 * every `.tex`, `.cls`, `.sty` and `.bib` file MINUS the generated `.bib` of
 * every OTHER artifact (`src/bibliography/<id>.bib`, spec §2b): the same
 * ordered set that feeds the digest below.  Restricting the query to THAT set
 * is what closes the build loop: a commit that only lands artifacts
 * (`build/`, `checksums.txt`, `CITATION.cff`, `.zenodo.json`, `README.md`) is
 * invisible here, so the PDF committed by it prints the date of the last
 * SOURCE change and the next build prints the same date - it converges.  A
 * HEAD-wide `git log -1` instead prints, in the artifact it records, the
 * commit BEFORE that artifact's own commit, and the next build (HEAD moved by
 * the artifact commit) prints a different date forever.
 *
 * With ONE artifact and no per-artifact `.bib` the set is exactly the
 * pre-multi-artifact set, so the primary's epoch does not move gratuitously
 * (spec §5: single-artifact behavior identity).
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

/**
 * The slice of a resolved artifact the epoch/digest machinery reads: its
 * identity (which decides which generated `.bib` is foreign) and its source
 * (the entry point of the set).  Callers pass the objects of
 * `resolveArtifacts`; an omitted artifact means the transition default.
 */
export interface ArtifactRef {
  id: string;
  source: string;
}

/** The transition default (spec §5) — what a caller with no artifact gets. */
function defaultArtifact(): ArtifactRef {
  return { id: TRANSITION_DEFAULT_ID, source: TRANSITION_DEFAULT_SOURCE };
}

/**
 * The generated `.bib` files OWNED BY OTHER ARTIFACTS
 * (`src/bibliography/<id>.bib`, spec §2b).  They are excluded from this
 * artifact's source set so a citation record edited for one document never
 * restamps the other's `Last modified:` date; a record both documents cite
 * regenerates both `.bib` files and moves both epochs - correctly.  With one
 * artifact the set is empty and the source set is today's.
 */
function foreignBibliographies(artifact: ArtifactRef, artifacts: ArtifactRef[]): Set<string> {
  return new Set(
    artifacts.filter((other) => other.id !== artifact.id).map((other) => `src/bibliography/${other.id}.bib`)
  );
}

/** Every source file of ONE artifact's render, sorted by path. */
export function sourceFiles(
  artifact: ArtifactRef = defaultArtifact(),
  artifacts: ArtifactRef[] = [artifact]
): string[] {
  const files: string[] = [artifact.source];
  const exclude = foreignBibliographies(artifact, artifacts);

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
      else if (SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext)) && !exclude.has(path)) files.push(path);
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

/** What every function below resolves when its caller names no artifact. */
export interface SourceScope {
  /** The artifact whose set is read (default: the transition default). */
  artifact?: ArtifactRef;
  /** The whole resolved list — drives the foreign-`.bib` exclusion (spec §6). */
  artifacts?: ArtifactRef[];
  /**
   * The committed bytes of the artifact's own source, when the caller is
   * about to rewrite that file in place for the render (the build injects the
   * development version token); passing them keeps the digest derived from
   * the committed source and not from the temporary rewrite.
   */
  sourceBytes?: string;
}

/**
 * SHA-256 of ONE artifact's source tree in the WORKING DIRECTORY - the
 * epoch's own digest, exposed because the development identifier is its
 * leading hex.
 *
 * @param opts.artifact      the artifact whose set is hashed (spec §6).
 * @param opts.artifacts     the resolved list (foreign-`.bib` exclusion).
 * @param opts.sourceBytes   committed bytes of `artifact.source` (see SourceScope).
 */
export function getSourceDigest(opts: SourceScope = {}): string {
  const artifact = opts.artifact ?? defaultArtifact();
  const artifacts = opts.artifacts ?? [artifact];
  const pairs: Array<[string, Buffer]> = sourceFiles(artifact, artifacts).map((file) => {
    const bytes =
      file === artifact.source && opts.sourceBytes !== undefined
        ? Buffer.from(opts.sourceBytes, 'utf8')
        : readFileSync(file);
    return [file, bytes] as [string, Buffer];
  });
  return fingerprint(pairs);
}

/** The source paths recorded at HEAD: the same roots and extensions as the walk. */
function headSourceFiles(artifact: ArtifactRef, artifacts: ArtifactRef[]): string[] {
  const listed = spawnSync('git', ['ls-tree', '-r', '-z', '--name-only', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error('git ls-tree HEAD failed');

  const exclude = foreignBibliographies(artifact, artifacts);
  return listed.stdout
    .split('\0')
    .filter((path) => path.length > 0)
    .filter(
      (path) =>
        path === artifact.source ||
        (SOURCE_DIRS.some((dir) => path.startsWith(`${dir}/`)) &&
          SOURCE_EXTENSIONS.some((ext) => path.endsWith(ext)) &&
          !exclude.has(path))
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
export function getHeadSourceDigest(opts: SourceScope = {}): string | null {
  const artifact = opts.artifact ?? defaultArtifact();
  const artifacts = opts.artifacts ?? [artifact];
  let paths: string[];
  try {
    paths = headSourceFiles(artifact, artifacts);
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
 * Does ONE artifact's source set in the working tree differ from HEAD?
 *
 * True when a source file of that artifact was edited, added or deleted and
 * the change is not recorded yet - and false for a change outside its render
 * (a README, a script, or ANOTHER artifact's source alone does not dirty this
 * identifier, because none of it reaches this artifact's PDF). Callers that
 * already computed the working-tree digest pass it in.
 */
export function isSourceTreeDirty(opts: SourceScope & { workTreeDigest?: string } = {}): boolean {
  const headDigest = getHeadSourceDigest({ artifact: opts.artifact, artifacts: opts.artifacts });
  if (headDigest === null) return true;
  const workTreeDigest =
    opts.workTreeDigest ??
    getSourceDigest({ artifact: opts.artifact, artifacts: opts.artifacts, sourceBytes: opts.sourceBytes });
  return workTreeDigest !== headDigest;
}

/**
 * Commit time (seconds since the epoch) of the most recent commit that touched
 * any file of ONE artifact's SOURCE set, or `null` when git is unavailable or
 * that set carries no history.
 *
 * The pathspec is exactly `sourceFiles(artifact, artifacts)` - the same ordered
 * list the digest fingerprints - so a commit that only lands artifacts cannot
 * move the stamp and the build converges (see the header comment for the loop it
 * closes). Paths are passed after `--`, so none can be read as a revision.
 */
export function getSourceCommitEpoch(opts: SourceScope = {}): number | null {
  const artifact = opts.artifact ?? defaultArtifact();
  const artifacts = opts.artifacts ?? [artifact];
  const files = sourceFiles(artifact, artifacts);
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
 * The epoch that stamps ONE artifact's PDF and its page-1 "Last modified"
 * date (spec §6: two artifacts of one release may legitimately print different
 * dates while sharing `Version: vX.Y.Z`).
 *
 * Order: an explicit `SOURCE_DATE_EPOCH` in the environment (CI, an auditable
 * reproduction run), then the last commit that touched those sources, and only
 * when neither exists the content digest mapped into the fixed window - the
 * fallback is reported on stderr so a run can tell which construction produced
 * the stamp.
 */
export function getSourceEpoch(opts: SourceScope = {}): number {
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
