import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'fs';
import { getSourceEpoch } from '../utils/git.js';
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
}

export interface CompileOptions {
  /**
   * Runs latexmk and reports its exit status.  The default shells out to the
   * family's Docker image; the atomic-swap property test injects a runner so
   * the swap is exercised without a TeX installation.
   */
  runLatexmk?: () => LatexmkResult;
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

  console.log('  Running latexmk in Docker...');
  const cwd = process.cwd();

  const args = [
    'run', '--rm',
    '-v', `${cwd}:${cwd}`,
    '-w', cwd,
    '-e', `SOURCE_DATE_EPOCH=${commitEpoch}`,
    '-e', 'LC_ALL=C',
    '-e', 'LANG=C',
    // The paper prints `\today` ("last modified") in its date footnote, so the
    // calendar date must be the commit's own date as git records it (%ci,
    // UTC-6) and not the same instant read in UTC, which after 18:00 local
    // would be the next day.  Still deterministic: the zone is fixed and the
    // timestamp still comes from SOURCE_DATE_EPOCH, never from the clock.
    // POSIX form, not America/Mexico_City: the build image carries no
    // /usr/share/zoneinfo, so a named zone silently falls back to UTC.
    '-e', 'TZ=CST6',
    ...DOCKER_TEX_ENV.split(' '),
    DOCKER_IMAGE,
    'latexmk', '-pdf', '-interaction=nonstopmode', sourceTex,
  ];

  const runLatexmk =
    options.runLatexmk ??
    ((): LatexmkResult => {
      const result = spawnSync('docker', args, {
        stdio: 'pipe',
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      });
      return { status: result.status, stdout: result.stdout, stderr: result.stderr };
    });

  const result = runLatexmk();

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
      printLogTail(`build/${baseName}.log`);
      throw new Error(
        `latexmk failed with exit code ${result.status} - see log tail above.`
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