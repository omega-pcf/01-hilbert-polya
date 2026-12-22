import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'fs';
import { getSourceEpoch } from '../utils/git.js';
import { artifactOutputPdf } from '../utils/artifacts.js';
import { writeBuildDate } from '../utils/builddate.js';
import type { ArtifactConfig, ReleaseConfig } from '../types.js';

/**
 * The two compilation rounds of the multi-artifact build (spec §4): round 1
 * gives every artifact its own first-pass `.aux`, round 2 hands each artifact
 * a complete peer `.aux`, so the cross-references of a cycle converge for two
 * documents as for N.  A caller that passes no `round` (the atomic-swap
 * property test) renders one pass and is gated exactly the same way.
 */
export const COMPILATION_ROUNDS = 2;

/**
 * Print the tail of the LaTeX log file when compilation fails, so the
 * actual TeX error is visible instead of being swallowed by latexmk.
 */
function printLogTail(logPath: string): void {
  if (!existsSync(logPath)) {
    console.error(`    (log file ${logPath} not found)`);
    return;
  }
  const log = readFileSync(logPath, 'utf8');
  const lines = log.split('\n');
  const tail = lines.slice(-80).join('\n');
  console.error(`\n--- last 80 lines of ${logPath} ---\n${tail}\n--- end log ---\n`);
}

const DOCKER_IMAGE = 'kjarosh/latex:2024.4-full';

const DOCKER_TEX_ENV = [
  '-e TEXMFDIST=/opt/texlive/texmf-dist',
  '-e TEXMFHOME=/dev/null',
  '-e TEXMFLOCAL=/opt/texlive/texmf-local',
  '-e TEXMFSYSCONFIG=/opt/texlive/texmf-config',
  '-e TEXMFSYSVAR=/opt/texlive/texmf-var',
].join(' ');

/** The outcome of one latexmk invocation (injected by the property test). */
export interface LatexmkResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Why `status` is null (spawn failure) or who killed the client (signal). */
  error?: string;
}

export interface CompileOptions {
  /**
   * Runs latexmk and reports its exit status.  The default shells out to the
   * family's Docker image; the atomic-swap property test injects a runner so
   * the swap is exercised without a TeX installation.
   */
  runLatexmk?: () => LatexmkResult;
  /**
   * The epoch stamped into the PDF and into `build/builddate.tex`.  Defaults
   * to THIS artifact's content epoch (scripts/utils/git.ts), which the caller
   * precomputes per artifact: the dev-token rewrite of one source must not
   * move another artifact's date (spec §6).
   */
  epoch?: number;
  /**
   * 1-based pass of `COMPILATION_ROUNDS`.  The log gate runs on the last
   * round — and on every caller that renders a single pass — never on the
   * intermediate one, whose `.aux` set is still incomplete by construction.
   */
  round?: number;
}

/** The slice of `spawnSync` the runner needs; the test fakes it. */
export type SpawnFn = (command: string, args: string[]) => {
  status: number | null;
  stdout: string | null;
  stderr: string | null;
  error?: Error & { code?: string };
  signal?: NodeJS.Signals | null;
};

const spawnDocker: SpawnFn = (command, args) =>
  spawnSync(command, args, {
    stdio: 'pipe',
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

function waitMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * `status: null` means the client itself never ran: the spawn failed (a fork
 * under load returns EAGAIN, an exhausted cgroup refuses the pid) or it was
 * killed before reporting.  Both causes are transient by nature, so they get
 * exactly one retry after a short wait; a real latexmk exit code is never
 * retried, and the cause rides along so the failure names it instead of only
 * "exit code null".
 */
export function spawnLatexmk(args: string[], spawn: SpawnFn = spawnDocker): LatexmkResult {
  for (let attempt = 0; ; attempt += 1) {
    // PATH first, then the absolute locations: a shell whose PATH has lost the
    // system directories must still find the docker CLI (a release run once
    // failed with `spawnSync docker ENOENT` while /usr/bin/docker was there).
    let result = spawn('docker', args);
    for (const bin of ['/usr/bin/docker', '/snap/bin/docker']) {
      if (result.error?.code !== 'ENOENT') break;
      result = spawn(bin, args);
    }
    const cause =
      result.error !== undefined
        ? result.error.message
        : result.signal !== undefined && result.signal !== null
          ? `killed by ${result.signal}`
          : undefined;
    if (cause !== undefined && attempt === 0) {
      waitMs(500);
      continue;
    }
    return {
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      ...(cause !== undefined ? { error: cause } : {}),
    };
  }
}

/**
 * The docker CLI being executable says nothing about the daemon answering:
 * a session that never received the docker group token (usermod whose
 * re-login did not reach a surviving systemd --user manager — the groups
 * are fixed at manager start) and a stopped daemon both come back as the
 * CLIENT exiting non-zero with the reason on stderr.  Left alone the round
 * loop reports that as a generic "latexmk failed with exit code 1" beside a
 * log that was never written.  Probe once before the rounds and name the
 * fix instead (docs/installation.md §2).
 */
export function assertDockerReachable(run: SpawnFn = spawnDocker): void {
  // `docker info` templates the top-level object directly (no `.Server`
  // wrapper): `.ServerVersion` is the field that survives docker CLI majors.
  const probe = run('docker', ['info', '--format', '{{.ServerVersion}}']);
  if (probe.status === 0) return;
  const detail = `${probe.stderr ?? ''}\n${probe.error?.message ?? ''}`;
  if (/permission denied while trying to connect/i.test(detail)) {
    throw new Error(
      'docker preflight failed: this session carries no docker group token —'
        + ' the membership is in /etc/group but a surviving systemd --user'
        + ' manager keeps spawning with the pre-usermod groups; log out fully'
        + ' (or reboot), or run the build via `sg docker -c ...`'
        + ' (docs/installation.md §2).'
    );
  }
  if (/cannot connect to the docker daemon|is the docker daemon running/i.test(detail)) {
    throw new Error(
      'docker preflight failed: the Docker daemon is not running —'
        + ' `sudo systemctl start docker` (docs/installation.md §2).'
    );
  }
  if (probe.error?.code === 'ENOENT') {
    throw new Error(
      'docker preflight failed: the docker CLI is not installed'
        + ' (docs/installation.md §2).'
    );
  }
  throw new Error(
    `docker preflight failed: ${detail.trim() || `exit ${probe.status}`}`
      + ' (docs/installation.md §2).'
  );
}

/**
 * A non-zero latexmk exit is not the only failure mode: a render can exit 0
 * and still leave a truncated, empty or text-less PDF.  The swap only happens
 * once the staged file is a PDF that actually carries extractable text, so a
 * broken render never replaces the committed document.  Exported because the
 * merged artifact (spec §2d, scripts/tasks/merge.ts) gates its staged join
 * with the very same check.
 */
export function verifyPdf(path: string): void {
  if (!existsSync(path)) {
    throw new Error(`PDF compilation failed - ${path} not found.`);
  }
  const size = statSync(path).size;
  if (size === 0) {
    throw new Error(`PDF compilation failed - ${path} is empty.`);
  }
  const text = spawnSync('pdftotext', ['-q', path, '-'], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  if (text.status !== 0) {
    throw new Error(
      `PDF compilation failed - pdftotext exited ${text.status} on ${path}: ` +
        `${(text.stderr || '').trim() || 'no diagnostic'}`
    );
  }
  if (!text.stdout.trim()) {
    throw new Error(`PDF compilation failed - ${path} carries no extractable text.`);
  }
}

/* ------------------------------------------------------------- log gate (§4) */

/**
 * A latexmk exit code of 0 only proves the run finished, not that the render
 * is publishable: an unresolved `\ref` or `\citation`, a foreign `.aux` (one
 * artifact's cross-references reaching into another's log), a missing or
 * duplicated `Output written` line, or a float too large for the page all pass
 * silently.  The patterns below are the spec §4 gate, verbatim, evaluated per
 * artifact against that artifact's own log.
 */
const REF_UNDEFINED = /Reference `[^']*' on page \d+ undefined/g;
const CIT_UNDEFINED = /Citation `[^']*' on page \d+ undefined/g;
const NO_FILE_AUX = /^No file .*\.aux/gm;
const OUTPUT_WRITTEN_HEAD = 'Output written on build/';
const FLOAT_TOO_LARGE = /Float too large/g;

function countMatches(log: string, re: RegExp): number {
  re.lastIndex = 0;
  return [...log.matchAll(re)].length;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Every violation of the §4 gate found in `log`, as human-readable lines —
 * empty when the log is clean.  Exported so the verdict can be asserted
 * without a TeX installation (the property test drives it with fixtures).
 *
 * The `Output written` line may name either the latexmk output of THIS
 * source (`build/<stem>.pdf`) or the versioned name the swap is heading for
 * (`build/<output>-v*.pdf`); anything else, or a second line, is a gate
 * failure: exactly one document was rendered.
 */
export function logGateProblems(log: string, artifact: ArtifactConfig): string[] {
  const problems: string[] = [];
  const stem = artifact.source.replace(/\.tex$/, '');

  const undefinedRefs = countMatches(log, REF_UNDEFINED);
  if (undefinedRefs > 0) {
    problems.push(
      `${undefinedRefs} undefined reference(s) (\`Reference … on page … undefined\`) — an unresolved \\ref survived the final round`
    );
  }
  const undefinedCites = countMatches(log, CIT_UNDEFINED);
  if (undefinedCites > 0) {
    problems.push(
      `${undefinedCites} undefined citation(s) (\`Citation … on page … undefined\`) — a citation leaked past round 2`
    );
  }
  for (const match of log.matchAll(NO_FILE_AUX)) {
    const line = match[0];
    const file = line.slice('No file '.length).replace(/\.$/, '');
    // The first run of a clean build dir legitimately reports the artifact's
    // OWN missing .aux; anything else is a foreign document's file.
    if (file !== `${stem}.aux` && file !== `build/${stem}.aux`) {
      problems.push(`foreign .aux in the log: "${line}" — ${artifact.source} must open only ${stem}.aux`);
    }
  }
  const outputRe = new RegExp(
    `${OUTPUT_WRITTEN_HEAD}(?:${escapeRegExp(stem)}|${escapeRegExp(artifact.output)}-v[^ ]*)\\.pdf \\((\\d+) pages?`,
    'g'
  );
  const outputs = [...log.matchAll(outputRe)];
  if (outputs.length !== 1) {
    problems.push(`expected exactly one "${OUTPUT_WRITTEN_HEAD}${stem}.pdf (N pages" line, found ${outputs.length}`);
  }
  const oversized = countMatches(log, FLOAT_TOO_LARGE);
  if (oversized > 0) {
    problems.push(`${oversized} \`Float too large\` line(s) — an unrenderable float reached the PDF`);
  }
  return problems;
}

/**
 * The gate as the build runs it: read the artifact's log, print its tail and
 * throw BEFORE any swap, so a half-resolved render never replaces a committed
 * artifact (spec §4).
 */
export function assertLogGate(logPath: string, artifact: ArtifactConfig): void {
  if (!existsSync(logPath)) {
    printLogTail(logPath);
    throw new Error(`log gate: ${logPath} not found — ${artifact.source} produced no LaTeX log.`);
  }
  const problems = logGateProblems(readFileSync(logPath, 'utf8'), artifact);
  if (problems.length === 0) return;
  printLogTail(logPath);
  throw new Error(
    `log gate failed for artifact "${artifact.id}" (${logPath}):\n` +
      problems.map((problem) => `  - ${problem}`).join('\n')
  );
}

export function compilePDF(
  config: ReleaseConfig,
  artifact: ArtifactConfig,
  options: CompileOptions = {}
): void {
  const sourceTex = artifact.source;
  const outputPdf = artifactOutputPdf(config, artifact);
  const commitEpoch = options.epoch ?? getSourceEpoch({ artifact, artifacts: config.artifacts });
  const round = options.round;

  console.log(
    `\n📄 Compiling ${sourceTex} to ${outputPdf} with SOURCE_DATE_EPOCH=${commitEpoch}` +
      (round === undefined ? '...' : ` (round ${round}/${COMPILATION_ROUNDS})...`)
  );
  mkdirSync('build', { recursive: true });
  // The date the paper prints cannot come from `\today`: pdfTeX honours
  // SOURCE_DATE_EPOCH for the PDF timestamps but reads `\today` from the wall
  // clock, which made the render reproducible only on the day it ran. The
  // frontmatter inputs `build/builddate.tex`, written here from the same epoch
  // that stamps the PDF, so the printed date and /CreationDate move together.
  writeBuildDate(commitEpoch);

  console.log('  Running latexmk in Docker...');
  const cwd = process.cwd();

  const args = [
    'run', '--rm',
    '-v', `${cwd}:${cwd}`,
    '-w', cwd,
    '-e', `SOURCE_DATE_EPOCH=${commitEpoch}`,
    '-e', 'LC_ALL=C',
    '-e', 'LANG=C',
    // No `TZ` is passed (DEC-002): the printed date comes from
    // build/builddate.tex, written in UTC from the same epoch that stamps the
    // PDF, and `\today` is never rendered — so nothing in the container reads
    // a zone.  pdfTeX honours SOURCE_DATE_EPOCH for /CreationDate and /ModDate
    // directly; the former `-e TZ=CST6` was dead once the page-1 date stopped
    // coming from `\today`, and it is removed rather than left as a magic
    // number no consumer could justify.
    ...DOCKER_TEX_ENV.split(' '),
    DOCKER_IMAGE,
    'latexmk', '-pdf', '-interaction=nonstopmode', sourceTex,
  ];

  // The injected runner replaces the whole Docker layer (the property test
  // fakes it without a TeX installation), so the preflight belongs to the
  // default runner: probe the daemon before round 1 spends its minutes.
  const run =
    options.runLatexmk ??
    ((): LatexmkResult => {
      assertDockerReachable();
      return spawnLatexmk(args);
    });

  const result = run();

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  const baseName = sourceTex.replace('.tex', '');
  const sourcePdf = `build/${baseName}.pdf`;
  // Compile -> verify -> rename, never compile straight onto the final name.
  // `build/<document>.pdf.tmp` is written in the SAME directory as the final
  // artifact, so the last rename is atomic: the versioned name either holds the
  // previous document or the complete new one, never a half-written file.  Any
  // failure path removes the temporaries and leaves the committed PDF as it
  // was (the old versioned PDFs are pruned only after a successful swap).
  const stagedPdf = `${outputPdf}.tmp`;
  try {
    // Fail loudly: a non-zero latexmk exit must abort the build even if a
    // stale PDF from a previous run is still on disk.
    if (result.status !== 0) {
      const cause = result.error === undefined ? '' : ` (${result.error})`;
      // A docker-layer rejection never wrote a LaTeX log: the daemon's own
      // message is the cause, so "(log file … not found)" beside it is noise
      // that hides the real one (the preflight above usually gets here first;
      // this covers the daemon dying between the probe and the rounds).
      const dockerLayer =
        /permission denied while trying to connect|cannot connect to the docker daemon/i.test(
          result.stderr
        );
      if (cause === '' && !dockerLayer) printLogTail(`build/${baseName}.log`);
      // Spawn-level failure (the client itself never ran) and a daemon that
      // rejected the client both name the missing dependency and the fix
      // instead of leaving "exit code null"/a bare "exit code 1" to be
      // decoded: a docker-less or docker-inaccessible host must fail fast
      // with the actionable cause (docs/installation.md §2).
      const dependencyHint =
        result.error !== undefined
          ? '\nThe Docker client itself did not run — the reproducible build requires Docker'
            + ' (docs/installation.md §2): install it and give this user access'
            + ' (sudo usermod -aG docker "$USER", then log out FULLY — a'
            + ' surviving systemd --user manager keeps the old groups).'
          : dockerLayer
            ? '\nThe Docker daemon rejected the client before latexmk ran —'
              + ' see docs/installation.md §2 (docker group token or daemon state).'
            : '';
      throw new Error(
        `latexmk failed with exit code ${result.status}${cause}${dependencyHint} - see log tail above.`
      );
    }
    // The §4 gate: on the last round (and on any single-pass run), before the
    // staged PDF is even looked at, so nothing is swapped on a log that still
    // carries unresolved references.
    const finalRound = round === undefined || round >= COMPILATION_ROUNDS;
    if (finalRound) {
      assertLogGate(`build/${baseName}.log`, artifact);
    }
    const bcfPath = `build/${baseName}.bcf`;
    if (existsSync(bcfPath)) {
      const bcfContent = readFileSync(bcfPath, 'utf8');
      const versionMatch = bcfContent.match(/bltxversion="(\d+\.\d+)"/);
      if (versionMatch && versionMatch[1] !== '3.20') {
        throw new Error(
          `Biber/biblatex version mismatch: bcf has bltxversion=${versionMatch[1]}, expected 3.20.`
        );
      }
    }

    // A biber abort (e.g. malformed bibliography data) can leave the build
    // without entries; catch it instead of shipping a PDF with no references.
    const bblPath = `build/${baseName}.bbl`;
    if (existsSync(bcfPath)
        && !(existsSync(bblPath) && readFileSync(bblPath, 'utf8').includes('\\entry'))) {
      printLogTail(`build/${baseName}.log`);
      throw new Error(
        'biber produced no or an empty .bbl - the bibliography would be missing.'
      );
    }

    if (!existsSync(sourcePdf)) {
      printLogTail(`build/${baseName}.log`);
      throw new Error(
        `PDF compilation failed - ${sourcePdf} not found.\n` +
        `Docker exit: ${result.status}`
      );
    }

    verifyPdf(sourcePdf);
    // THE SWAP — final round only.  An intermediate round must not publish:
    // round 1's render is the half-resolved one (its own labels are complete
    // but it has not yet seen a complete peer `.aux`), and the §4 log gate
    // only runs on the last round.  Promoting it here meant a round-2 gate
    // failure left the half-resolved round-1 PDF where the committed artifact
    // lives — contradicting docs/build-pipeline.md's "a half-resolved render
    // never replaces a committed PDF".  A non-final round therefore leaves its
    // render at `build/<stem>.pdf` and the `finally` below clears it, so round
    // 2 starts from exactly the state it started from before (no versioned
    // PDF is touched until the gated round has proved itself), and the
    // byte-stability and single-artifact identity gates are unaffected.
    if (finalRound) {
      renameSync(sourcePdf, stagedPdf);
      verifyPdf(stagedPdf);
      renameSync(stagedPdf, outputPdf);
    }
  } finally {
    rmSync(stagedPdf, { force: true });
    rmSync(sourcePdf, { force: true });
  }
  console.log(`✓ Compiled ${outputPdf} with SOURCE_DATE_EPOCH=${commitEpoch}`);
}
