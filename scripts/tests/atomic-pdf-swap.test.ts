/**
 * Property test for the ATOMIC PDF SWAP.
 *
 * The invariant: a versioned artifact (`build/document-vX.Y.Z.pdf`) is a
 * TRACKED file, so a failed render must leave it byte-identical in the working
 * tree — the build compiles into a temporary, verifies it, renames it over the
 * final name atomically, and prunes the earlier versions only afterwards.
 *
 * The properties pinned here are:
 *
 *   (i)   a non-zero latexmk exit leaves the committed PDF byte-identical and
 *         removes the temporaries (no half-written `*.tmp`, no `build/*.pdf`);
 *   (ii)  a render that exits 0 but produces an empty or text-less PDF is a
 *         FAILURE, with the same guarantees (exit status alone proves nothing);
 *   (iii) a successful render publishes the new bytes and leaves no temporary
 *         behind;
 *   (iv)  the intermediate purge preserves the versioned PDFs, and the version
 *         prune keeps only the artifact that was just published;
 *   (v)   a spawn-level failure (the docker client never ran: `status` null)
 *         is retried exactly once and the failure names its cause, while a
 *         real latexmk exit code is never retried.
 *
 * Each case runs in a throwaway directory; the real `compilePDF` is driven
 * through its injected latexmk runner, so the swap logic under test is the one
 * the release build uses.
 *
 * Run: `pnpm run test:build` (node:test through tsx - no extra dependency).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import { spawnSync } from 'child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { compilePDF, spawnLatexmk } from '../tasks/compile.js';
import type { SpawnFn } from '../tasks/compile.js';
import { cleanBuildDir, cleanBuildIntermediates, cleanupOldVersions, resetGeneratedFiles } from '../tasks/cleanup.js';
import { releaseArtifactProblems } from '../tasks/verify-release.js';
import type { ReleaseConfig } from '../types.js';
import { artifactOutputPdf, resolveArtifacts } from '../utils/artifacts.js';

const VERSION = '1.0.0';
// Pinned THROUGH THE RESOLVER (multi-artifact build spec §2/§5): the transition
// default derives exactly the pre-multi-artifact literal path.
const ARTIFACT = resolveArtifacts({})[0];
const OUTPUT_PDF = artifactOutputPdf({ buildDir: 'build', version: VERSION }, ARTIFACT);

function config(): ReleaseConfig {
  return {
    version: VERSION,
    buildDir: 'build',
    checksumsFile: 'checksums.txt',
    artifacts: [ARTIFACT],
  };
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A minimal, valid single-page PDF carrying `text` (pdftotext reads it). */
function makePdf(text: string): Buffer {
  const content = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xrefAt = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  body += `startxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

function withFixture(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'pcf-pdf-swap-'));
  const previousCwd = process.cwd();
  const previousEpoch = process.env.SOURCE_DATE_EPOCH;
  delete process.env.SOURCE_DATE_EPOCH;
  try {
    mkdirSync(join(dir, 'build'));
    writeFileSync(join(dir, 'main.tex'), '\\documentclass{article}\n');
    writeFileSync(join(dir, OUTPUT_PDF), makePdf('previous release'));
    // A clean §4 log (the fake latexmk runner never writes one): every
    // successful compile in this fixture must pass the artifact log gate.
    writeFileSync(
      join(dir, 'build', 'main.log'),
      `Output written on build/${ARTIFACT.source.replace(/\.tex$/, '')}.pdf (1 page, 1000 bytes).\n`
    );
    process.chdir(dir);
    run(dir);
  } finally {
    process.chdir(previousCwd);
    if (previousEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = previousEpoch;
    rmSync(dir, { recursive: true, force: true });
  }
}

function stagedFiles(dir: string): string[] {
  return readdirSync(join(dir, 'build')).filter(name => name.endsWith('.tmp'));
}

test('a failed compile keeps the committed PDF byte-identical', () => {
  withFixture(dir => {
    const before = readFileSync(join(dir, OUTPUT_PDF));
    const beforeHash = sha256(before);

    assert.throws(
      () =>
        compilePDF(config(), ARTIFACT, { epoch: 0,
          runLatexmk: () => {
            // A real broken render leaves a truncated PDF behind; the failure
            // path must remove it along with the staging file.
            writeFileSync(join(dir, 'build', 'main.pdf'), '%PDF-1.4 partial');
            return {
              status: 1,
              stdout: '',
              stderr: '! Undefined control sequence.\n',
            };
          },
        }),
      /latexmk failed with exit code 1/
    );

    const after = readFileSync(join(dir, OUTPUT_PDF));
    assert.equal(sha256(after), beforeHash, 'the committed PDF must not change');
    assert.deepEqual(after, before, 'the committed PDF must stay byte-identical');
    assert.deepEqual(stagedFiles(dir), [], 'no staging file survives a failure');
    assert.ok(!existsSync(join(dir, 'build', 'main.pdf')), 'no intermediate PDF survives');
  });
});

test('exit 0 with an empty or text-less PDF is a failed build, not a swap', () => {
  withFixture(dir => {
    const beforeHash = sha256(readFileSync(join(dir, OUTPUT_PDF)));

    // An empty file: latexmk "succeeded", the artifact is garbage.
    assert.throws(
      () =>
        compilePDF(config(), ARTIFACT, { epoch: 0,
          runLatexmk: () => {
            writeFileSync(join(dir, 'build', 'main.pdf'), '');
            return { status: 0, stdout: '', stderr: '' };
          },
        }),
      /is empty/
    );
    assert.equal(sha256(readFileSync(join(dir, OUTPUT_PDF))), beforeHash);
    assert.deepEqual(stagedFiles(dir), []);
    assert.ok(!existsSync(join(dir, 'build', 'main.pdf')));

    // A file that is not a readable PDF: pdftotext cannot extract text.
    assert.throws(
      () =>
        compilePDF(config(), ARTIFACT, { epoch: 0,
          runLatexmk: () => {
            writeFileSync(join(dir, 'build', 'main.pdf'), '%PDF-1.4 truncated');
            return { status: 0, stdout: '', stderr: '' };
          },
        }),
      /pdftotext|no extractable text/
    );
    assert.equal(sha256(readFileSync(join(dir, OUTPUT_PDF))), beforeHash);
    assert.deepEqual(stagedFiles(dir), []);
    assert.ok(!existsSync(join(dir, 'build', 'main.pdf')));
  });
});

test('a successful compile swaps the new PDF in and leaves no temporary', () => {
  withFixture(dir => {
    const previousHash = sha256(readFileSync(join(dir, OUTPUT_PDF)));
    const fresh = makePdf('new release');

    compilePDF(config(), ARTIFACT, { epoch: 0,
      runLatexmk: () => {
        writeFileSync(join(dir, 'build', 'main.pdf'), fresh);
        return { status: 0, stdout: '', stderr: '' };
      },
    });

    const published = readFileSync(join(dir, OUTPUT_PDF));
    assert.notEqual(sha256(published), previousHash);
    assert.deepEqual(published, fresh, 'the published bytes are the rendered bytes');
    assert.deepEqual(stagedFiles(dir), [], 'the staging file is renamed away');
    assert.ok(!existsSync(join(dir, 'build', 'main.pdf')));
  });
});

test('the intermediate purge preserves versioned PDFs and the prune keeps the new one', () => {
  withFixture(dir => {
    const build = join(dir, 'build');
const previous = join(build, `${ARTIFACT.output}-v0.9.0.pdf`);
    writeFileSync(previous, makePdf('0.9.0'));
    writeFileSync(join(build, 'main.aux'), 'stale');
    writeFileSync(join(build, 'main.pdf'), 'stale');
    writeFileSync(join(dir, `${OUTPUT_PDF}.tmp`), 'stale');
    mkdirSync(join(build, 'src'));
    writeFileSync(join(build, 'src', 'chapter.aux'), 'stale');

    cleanBuildIntermediates(build);
    assert.ok(existsSync(previous), 'an existing versioned PDF is not an intermediate');
    assert.ok(existsSync(join(dir, OUTPUT_PDF)), 'the committed PDF survives the purge');
    assert.ok(!existsSync(join(build, 'main.aux')));
    assert.ok(!existsSync(join(build, 'main.pdf')));
    assert.ok(!existsSync(join(build, `${OUTPUT_PDF}.tmp`)));
    assert.ok(!existsSync(join(build, 'src')));

    cleanupOldVersions(build, basename(OUTPUT_PDF));
    assert.ok(!existsSync(previous), 'the earlier version is pruned after the swap');
    assert.ok(existsSync(join(dir, OUTPUT_PDF)), 'the published version is kept');
  });
});
test('a spawn-level failure is retried once and its cause rides along', () => {
  let calls = 0;
  const flaky: SpawnFn = () => {
    calls += 1;
    if (calls === 1) {
      return { status: null, stdout: null, stderr: null, error: new Error('spawnSync docker EAGAIN') };
    }
    return { status: 0, stdout: '', stderr: '' };
  };
  const result = spawnLatexmk(['latexmk'], flaky);
  assert.equal(calls, 2, 'the transient spawn failure is retried exactly once');
  assert.equal(result.status, 0, 'the retry succeeds');
  assert.equal(result.error, undefined, 'a success carries no cause');
});

test('a real latexmk exit code is never retried', () => {
  let calls = 0;
  const failing: SpawnFn = () => {
    calls += 1;
    return { status: 1, stdout: '', stderr: '! Undefined control sequence.\n' };
  };
  const result = spawnLatexmk(['latexmk'], failing);
  assert.equal(calls, 1, 'only a spawn-level failure is retried');
  assert.equal(result.status, 1);
});

test('a persistent spawn failure fails the build naming its cause', () => {
  withFixture(() => {
    assert.throws(
      () =>
        compilePDF(config(), ARTIFACT, { epoch: 0,
          runLatexmk: () => ({
            status: null,
            stdout: '',
            stderr: '',
            error: 'spawnSync docker EAGAIN',
          }),
        }),
      /latexmk failed with exit code null \(spawnSync docker EAGAIN\)/
    );
  });
});

test('a PATH that lost docker falls back to the absolute locations without waiting', () => {
  const seen: string[] = [];
  const noPath: SpawnFn = command => {
    seen.push(command);
    if (command === 'docker') {
      return {
        status: null,
        stdout: null,
        stderr: null,
        error: Object.assign(new Error('spawnSync docker ENOENT'), { code: 'ENOENT' }),
      };
    }
    return { status: 0, stdout: '', stderr: '' };
  };
  const result = spawnLatexmk(['latexmk'], noPath);
  assert.deepEqual(seen, ['docker', '/usr/bin/docker'], 'PATH first, then the absolute location');
  assert.equal(result.status, 0, 'the fallback attempt is the successful one');
  assert.equal(result.error, undefined);
});

test('build:cleanup leaves only the current versioned PDF behind', () => {
  withFixture(dir => {
    const build = join(dir, 'build');
    writeFileSync(join(build, `${ARTIFACT.output}-v0.4.0.pdf`), makePdf('previous release'));
    writeFileSync(join(build, `${ARTIFACT.output}-v0.6.0.pdf`), makePdf('failed bump'));
    writeFileSync(join(build, 'main.aux'), 'stale');
    writeFileSync(join(build, 'main.log'), 'stale');
    mkdirSync(join(build, 'src'));
    writeFileSync(join(build, 'src', 'chapter.aux'), 'stale');
    const before = readFileSync(join(dir, OUTPUT_PDF));

    cleanBuildDir('build', VERSION);

    assert.deepEqual(readdirSync(build), [basename(OUTPUT_PDF)], 'only the current artifact survives');
    assert.deepEqual(readFileSync(join(dir, OUTPUT_PDF)), before, 'the kept PDF is untouched');
    assert.ok(existsSync(join(dir, 'main.tex')), 'the source is out of scope');
  });
});

test('resetGeneratedFiles resets only the named tracked files, never the repo', () => {
  withFixture(dir => {
    const git = (...args: string[]): ReturnType<typeof spawnSync> =>
      spawnSync('git', ['-c', 'core.fileMode=false', '-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
    assert.equal(git('init', '-q').status, 0);
    writeFileSync(join(dir, 'generated.txt'), 'committed');
    writeFileSync(join(dir, 'foreign.txt'), 'committed');
    assert.equal(git('add', '.').status, 0);
    assert.equal(git('commit', '-qm', 'fixture').status, 0);

    // The residue of a failed release: the derived file modified, a foreign
    // file modified, and an untracked file added.
    writeFileSync(join(dir, 'generated.txt'), 'dirty');
    writeFileSync(join(dir, 'foreign.txt'), 'dirty');
    writeFileSync(join(dir, 'untracked.txt'), 'dirty');

    const reset = resetGeneratedFiles(['generated.txt', 'untracked.txt'], dir);

    assert.deepEqual(reset, ['generated.txt'], 'only the tracked, named file is reset');
    assert.equal(readFileSync(join(dir, 'generated.txt'), 'utf8'), 'committed');
    assert.equal(readFileSync(join(dir, 'foreign.txt'), 'utf8'), 'dirty', 'files outside the list are never touched');
    assert.equal(readFileSync(join(dir, 'untracked.txt'), 'utf8'), 'dirty', 'an untracked file has no committed state');
    assert.equal(String(git('status', '--porcelain').stdout).trimEnd(), ' M foreign.txt\n?? untracked.txt');
  });
});

test('the release artifact guard compares the on-disk PDF against the tag', () => {
  const tag = 'a'.repeat(64);
  // Pinned through the resolver: the path the tag's checksums.txt names is
  // the declared artifact's derived path, never a typed literal (spec §6).
  const pdf = artifactOutputPdf({ buildDir: 'build', version: '1.0.0' }, ARTIFACT);
  const tagChecksums = `${tag}  ${pdf}\n`;

  assert.deepEqual(
    releaseArtifactProblems({
      version: '1.0.0',
      diskPdfShas: { [pdf]: tag },
      tagChecksums,
      diskChecksums: tagChecksums,
    }),
    [],
    'the tag artifact passes'
  );

  const rebuilt = releaseArtifactProblems({
    version: '1.0.0',
    diskPdfShas: { [pdf]: 'b'.repeat(64) },
    tagChecksums,
    diskChecksums: tagChecksums,
  });
  assert.equal(rebuilt.length, 1);
  assert.match(rebuilt[0], /rebuilt after the release render/);

  const drifted = releaseArtifactProblems({
    version: '1.0.0',
    diskPdfShas: { [pdf]: tag },
    tagChecksums,
    diskChecksums: `${'c'.repeat(64)}  ${pdf}\n`,
  });
  assert.equal(drifted.length, 1);
  assert.match(drifted[0], /working-tree checksums\.txt/);

  // Every row of the tag is compared (multi-artifact build spec §6), not just
  // the first one: a second artifact that is missing or rebuilt fails too.
  const second = 'd'.repeat(64);
  const secondPdf = 'build/other-v1.0.0.pdf';
  const twoRows = `${tag}  ${pdf}\n${second}  ${secondPdf}\n`;
  assert.deepEqual(
    releaseArtifactProblems({
      version: '1.0.0',
      diskPdfShas: { [pdf]: tag, [secondPdf]: second },
      tagChecksums: twoRows,
      diskChecksums: twoRows,
    }),
    [],
    'both rows pass'
  );
  const missingSecond = releaseArtifactProblems({
    version: '1.0.0',
    diskPdfShas: { [pdf]: tag },
    tagChecksums: twoRows,
    diskChecksums: twoRows,
  });
  assert.equal(missingSecond.length, 1);
  assert.match(missingSecond[0], /other-v1\.0\.0\.pdf/);
});
