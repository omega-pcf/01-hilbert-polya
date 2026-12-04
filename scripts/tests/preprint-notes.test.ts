/**
 * The preprint note of `citation.csl.json` is the release's version.
 *
 * `scripts/tasks/preprint-notes.ts` writes `Preprint, version X` into the one
 * record that *is* this repository's paper: the entry whose `DOI` equals
 * `package.json`'s `metadata.doi` (the concept DOI). Three properties of the
 * contract are pinned here:
 *
 * - the DOI decides, not the citation key: an entry carrying our concept DOI
 *   is stamped whatever its key is called today, and a sibling carrying
 *   another DOI is never stamped with our version;
 * - without a concept DOI the `SELF_CITATION_KEYS` list is the fallback, and
 *   only for an entry that has no DOI of its own — an entry with somebody
 *   else's DOI stays a sibling;
 * - the note is a pure function of the previous note and the version, so a
 *   second run writes nothing and `--check` then reports `up to date` —
 *   asserted after a positive control that the first run did stamp the note,
 *   and followed by a new version that must move it: byte-identity alone is
 *   also the identity of a run that wrote nothing at all.
 *
 * Every case builds its own `citation.csl.json` and `package.json` in a fresh
 * temporary directory and runs the real CLI there, so the assertion is on the
 * bytes a human reads. The fixtures are synthetic on purpose: the file runs
 * unchanged in every repository of the family, whether or not the repository
 * carries an entry of its own — the guard is tested without being depended
 * on. It lives in the shared TS harness because `test:build` runs everywhere,
 * while the Python file it replaces (01's `tests/test_preprint_notes.py`) was
 * never collected: that repository has no pytest suite.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'tasks', 'preprint-notes.ts');

/** Synthetic DOIs: no record of the family carries them. */
const OWN_DOI = '10.5281/zenodo.99990001';
const SIBLING_DOI = '10.5281/zenodo.99990002';
/** A canonical family key, used for the fallback and the sibling cases. */
const LISTED_KEY = 'gonzalez26oddzeta';

interface Item {
  id?: string;
  'citation-key'?: string;
  DOI?: string;
  note?: string;
  [key: string]: unknown;
}

interface CaseOptions {
  version?: string;
  doi?: string | null;
}

function writeCase(items: Item[], options: CaseOptions = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'preprint-notes-'));
  const { version = '9.8.7', doi = OWN_DOI } = options;
  writeFileSync(join(dir, 'citation.csl.json'), `${JSON.stringify(items, null, 2)}\n`, 'utf8');
  const metadata = doi === null ? {} : { doi };
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({ version, metadata }, null, 2)}\n`,
    'utf8'
  );
  return dir;
}

function run(dir: string, ...flags: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, ...flags, dir], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 120_000,
  });
}

function itemsOf(dir: string): Item[] {
  return JSON.parse(readFileSync(join(dir, 'citation.csl.json'), 'utf8')) as Item[];
}

function noteOf(dir: string, key: string): string | undefined {
  const item = itemsOf(dir).find((candidate) => candidate.id === key);
  assert.ok(item, `${key} not in ${join(dir, 'citation.csl.json')}`);
  return item.note;
}

function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

/** SHA-256 of the bytes a human reads, not of a re-serialised object. */
function digestOf(dir: string): string {
  return createHash('sha256').update(readFileSync(join(dir, 'citation.csl.json'))).digest('hex');
}

test('an empty note becomes the version clause', () => {
  const dir = writeCase([{ id: LISTED_KEY, DOI: OWN_DOI, type: 'article' }]);
  try {
    const result = run(dir);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(noteOf(dir, LISTED_KEY), 'Preprint, version 9.8.7');
  } finally {
    cleanup(dir);
  }
});

test('existing prose survives and closes its sentence', () => {
  const dir = writeCase([
    {
      id: LISTED_KEY,
      DOI: OWN_DOI,
      type: 'article',
      note: 'Concept DOI; this-version 10.5281/zenodo.99990003.',
    },
  ]);
  try {
    assert.equal(run(dir).status, 0);
    assert.equal(
      noteOf(dir, LISTED_KEY),
      'Concept DOI; this-version 10.5281/zenodo.99990003. Preprint, version 9.8.7'
    );
  } finally {
    cleanup(dir);
  }
});

test('a second run writes nothing and --check then reports up to date', () => {
  const dir = writeCase([{ id: LISTED_KEY, DOI: OWN_DOI, type: 'article', note: 'Concept DOI.' }]);
  try {
    // Positive control: without it the byte-identity below would also hold for
    // a run that never stamped the note (a guard that skipped its own record),
    // and the case would measure nothing.
    const first = run(dir);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(
      noteOf(dir, LISTED_KEY) ?? '',
      /^Concept DOI\. Preprint, version 9\.8\.7$/,
      `first run did not stamp the note: ${JSON.stringify(noteOf(dir, LISTED_KEY))}`
    );
    const stamped = digestOf(dir);

    // Second run: the same bytes, no rewrite, and --check agrees.
    const second = run(dir);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(digestOf(dir), stamped);
    assert.match(second.stdout, /already state version 9\.8\.7/);

    const fresh = run(dir, '--check');
    assert.equal(fresh.status, 0, fresh.stderr);
    assert.match(fresh.stdout, /up to date/);

    // Third run: idempotence with substance — a new package.json version must
    // move the note. A run that writes nothing is not idempotent, it is inert.
    const pkgPath = join(dir, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
    writeFileSync(pkgPath, `${JSON.stringify({ ...pkg, version: '7.7.7' }, null, 2)}\n`, 'utf8');

    const third = run(dir);
    assert.equal(third.status, 0, third.stdout + third.stderr);
    assert.match(
      noteOf(dir, LISTED_KEY) ?? '',
      /^Concept DOI\. Preprint, version 7\.7\.7$/,
      `third run did not follow package.json: ${JSON.stringify(noteOf(dir, LISTED_KEY))}`
    );
    assert.notEqual(digestOf(dir), stamped, 'the note did not change with the version');

    const renewed = run(dir, '--check');
    assert.equal(renewed.status, 0, renewed.stderr);
    assert.match(renewed.stdout, /up to date \(version 7\.7\.7\)/);
  } finally {
    cleanup(dir);
  }
});

test('the version follows package.json', () => {
  const dir = writeCase(
    [{ id: LISTED_KEY, DOI: OWN_DOI, type: 'article', note: 'Preprint, version 1.9.9' }],
    { version: '3.1.4' }
  );
  try {
    assert.equal(run(dir).status, 0);
    assert.equal(noteOf(dir, LISTED_KEY), 'Preprint, version 3.1.4');
  } finally {
    cleanup(dir);
  }
});

test('our record is stamped whatever its citation key is called', () => {
  const dir = writeCase([
    { id: 'gonzalez26oddzetaRenamed', DOI: OWN_DOI, type: 'article' },
    { id: LISTED_KEY, DOI: SIBLING_DOI, type: 'article', note: 'Preprint' },
  ]);
  try {
    assert.equal(run(dir).status, 0);
    assert.equal(noteOf(dir, 'gonzalez26oddzetaRenamed'), 'Preprint, version 9.8.7');
    assert.equal(noteOf(dir, LISTED_KEY), 'Preprint');
  } finally {
    cleanup(dir);
  }
});

test("a sibling's record is not stamped", () => {
  const dir = writeCase([
    { id: LISTED_KEY, DOI: OWN_DOI, type: 'article' },
    {
      id: 'gonzalez26cw',
      DOI: SIBLING_DOI,
      type: 'article',
      note: 'Preprint, version 1.3.0',
    },
  ]);
  try {
    assert.equal(run(dir).status, 0);
    assert.equal(noteOf(dir, LISTED_KEY), 'Preprint, version 9.8.7');
    // A sibling's preprint (canonical key, its own DOI), another version:
    // untouched.
    assert.equal(noteOf(dir, 'gonzalez26cw'), 'Preprint, version 1.3.0');
  } finally {
    cleanup(dir);
  }
});

test('without a concept DOI the key list is the fallback', () => {
  const dir = writeCase(
    [
      { id: LISTED_KEY, type: 'article' },
      { id: 'unlisted', type: 'article', note: 'not a self-citation key' },
      {
        id: 'gonzalez26cw',
        DOI: SIBLING_DOI,
        type: 'article',
        note: 'Preprint, version 1.3.0',
      },
    ],
    { doi: null }
  );
  try {
    assert.equal(run(dir).status, 0);
    // No DOI in package.json: a listed key with no DOI of its own is ours.
    assert.equal(noteOf(dir, LISTED_KEY), 'Preprint, version 9.8.7');
    assert.equal(noteOf(dir, 'unlisted'), 'not a self-citation key');
    // An entry carrying somebody else's DOI stays a sibling.
    assert.equal(noteOf(dir, 'gonzalez26cw'), 'Preprint, version 1.3.0');
  } finally {
    cleanup(dir);
  }
});

test('--check fails when stale and passes when fresh', () => {
  const dir = writeCase([{ id: LISTED_KEY, DOI: OWN_DOI, type: 'article' }]);
  try {
    const stale = run(dir, '--check');
    assert.notEqual(stale.status, 0, stale.stdout + stale.stderr);
    assert.match(stale.stderr, /out of sync/);

    assert.equal(run(dir).status, 0);
    const fresh = run(dir, '--check');
    assert.equal(fresh.status, 0, fresh.stderr);
    assert.match(fresh.stdout, /up to date/);
  } finally {
    cleanup(dir);
  }
});

test('a malformed version is refused', () => {
  const dir = writeCase([{ id: LISTED_KEY, DOI: OWN_DOI, type: 'article' }], {
    version: '9.8.7-dev',
  });
  try {
    const result = run(dir);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /clean X\.Y\.Z/);
  } finally {
    cleanup(dir);
  }
});
