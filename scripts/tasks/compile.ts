import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'fs';
import { getSourceEpoch } from '../utils/git.js';
import { writeBuildDate } from '../utils/builddate.js';
import type { ReleaseConfig } from '../types.js';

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
 * killed before reporting. Both causes are transient by nature, so they get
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
 * A non-zero latexmk exit is not the only failure mode: a render can exit 0
 * and still leave a truncated, empty or text-less PDF.  The swap only happens
 * once the staged file is a PDF that actually carries extractable text, so a
 * broken render never replaces the committed document.
 */
function verifyPdf(path: string): void {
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

export function compilePDF(
  config: ReleaseConfig,
  epoch: number = getSourceEpoch({ sourceTex: config.sourceTex }),
  options: CompileOptions = {}
): void {
  const { sourceTex, outputPdf } = config;
  const commitEpoch = epoch;

  console.log(`\n📄 Compiling PDF with SOURCE_DATE_EPOCH=${commitEpoch}...`);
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

  const run = options.runLatexmk ?? ((): LatexmkResult => spawnLatexmk(args));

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
      if (cause === '') printLogTail(`build/${baseName}.log`);
      throw new Error(
        `latexmk failed with exit code ${result.status}${cause} - see log tail above.`
      );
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
    renameSync(sourcePdf, stagedPdf);
    verifyPdf(stagedPdf);
    renameSync(stagedPdf, outputPdf);
  } finally {
    rmSync(stagedPdf, { force: true });
    rmSync(sourcePdf, { force: true });
  }
  console.log(`✓ Compiled ${outputPdf} with SOURCE_DATE_EPOCH=${commitEpoch}`);
}