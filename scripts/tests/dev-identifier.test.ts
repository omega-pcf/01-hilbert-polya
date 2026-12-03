/**
 * Property test for the DEVELOPMENT identifier (SPEC-004 §2, amended
 * 2026-12-02): the id printed by `vX.Y.Z-dev@<id>` derives from the CONTENT of
 * the render's sources, not from the commit.
 *
 * The five properties pinned here are the ones the amendment promises:
 *
 *   (i)   two invocations over the same tree print the same id;
 *   (ii)  committing that tree and invoking again prints the same id - the
 *         property a HEAD-derived id could not have;
 *   (iii) a change to a source prints a different id;
 *   (iv)  an uncommitted source change marks `-dirty`, and reverting it drops
 *         the marker (a change outside the render never marks it);
 *   (v)   the shape stays `vX.Y.Z-dev@<id>[-dirty]`, and the release path
 *         prints the clean `vX.Y.Z`.
 *
 * The fixture is a throwaway git repository with a minimal `package.json`,
 * `main.tex` and `src/` tree: the test drives the real `computeDisplayVersion`
 * and `injectDevVersion`, so it fails if either stops deriving from content.
 *
 * Run: `pnpm run test:build` (node:test through tsx - no extra dependency).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { computeDisplayVersion, injectDevVersion } from '../tasks/selfcitations.js';

const DEV_FORM = /^v\d+\.\d+\.\d+-dev@[0-9a-f]{7}(?:-dirty)?$/;
const RELEASE_FORM = /^v\d+\.\d+\.\d+$/;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

const TEX = [
  '% selfcite:begin id="version"',
  '\\date{January 1, 2026; \\textbf{Last modified:} \\today; \\textbf{Version:} \\texttt{v1.2.3}}',
  '% selfcite:end id="version"',
  '',
].join('\n');

test('the dev identifier derives from the source content, not from HEAD', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pcf-dev-id-'));
  const previousCwd = process.cwd();
  const previousReleaseIt = process.env.RELEASE_IT;
  delete process.env.RELEASE_IT;

  try {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.2.3' }, null, 2));
    writeFileSync(join(dir, 'main.tex'), TEX);
    writeFileSync(join(dir, 'src', 'chapter.tex'), 'First version of the chapter.\n');
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'fixture: record the initial tree');

    process.chdir(dir);

    // (i) The same tree, invoked twice, is the same identifier.
    const first = computeDisplayVersion();
    const again = computeDisplayVersion();
    assert.equal(again, first, 'two invocations over an unchanged tree must agree');
    assert.match(first, DEV_FORM);
    assert.ok(!first.endsWith('-dirty'), 'a committed tree is clean');

    // (ii) The commit that records a change does not move the identifier: the
    // uncommitted tree and the commit that records it print the same id (only
    // `-dirty` drops).  This is the property a HEAD-derived id could not have.
    writeFileSync(join(dir, 'src', 'chapter.tex'), 'Second version of the chapter.\n');
    const beforeCommit = computeDisplayVersion();
    assert.match(beforeCommit, DEV_FORM);
    assert.ok(beforeCommit.endsWith('-dirty'), 'the change is not recorded yet');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'fixture: record the change');
    const afterCommit = computeDisplayVersion();
    assert.equal(afterCommit, beforeCommit.replace(/-dirty$/, ''), 'committing the same content must not change the id');
    assert.ok(!afterCommit.endsWith('-dirty'));

    // (iii) A different source is a different identifier.
    writeFileSync(join(dir, 'src', 'chapter.tex'), 'Third version of the chapter.\n');
    const changed = computeDisplayVersion();
    assert.match(changed, DEV_FORM);
    assert.notEqual(changed.replace(/-dirty$/, ''), afterCommit, 'a changed source must print a new id');

    // (iv) `-dirty` follows the source digest: present while the change is
    // uncommitted, gone once the tree matches HEAD again - and a change
    // outside the render never marks it.
    assert.ok(changed.endsWith('-dirty'), 'an uncommitted source change is dirty');
    git(dir, 'checkout', '--', 'src/chapter.tex');
    const reverted = computeDisplayVersion();
    assert.equal(reverted, afterCommit, 'reverting to HEAD restores the id and drops -dirty');
    assert.ok(!reverted.endsWith('-dirty'));
    writeFileSync(join(dir, 'README.md'), 'a document that never enters the render\n');
    assert.equal(computeDisplayVersion(), afterCommit, 'a non-source change must not move the id or dirty it');

    // (v) Shapes: the dev form and the release form, and injection keeps the
    // monospace wrapper around the token.
    assert.match(first, DEV_FORM);
    assert.match(computeDisplayVersion('1.2.3'), RELEASE_FORM);
    assert.equal(computeDisplayVersion('1.2.3'), 'v1.2.3');
    const injected = injectDevVersion(TEX);
    assert.match(injected, /\\texttt\{v1\.2\.3-dev@[0-9a-f]{7}\}/);
    assert.equal(injectDevVersion(TEX, '1.2.3').includes('\\texttt{v1.2.3}'), true);
  } finally {
    process.chdir(previousCwd);
    if (previousReleaseIt === undefined) delete process.env.RELEASE_IT;
    else process.env.RELEASE_IT = previousReleaseIt;
    rmSync(dir, { recursive: true, force: true });
  }
});