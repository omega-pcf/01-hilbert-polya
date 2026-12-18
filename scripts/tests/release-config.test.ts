/**
 * The release configuration must LOAD at runtime, not merely type-check.
 *
 * `.release-it.ts` lives outside the tsconfig program, so a backtick template
 * in a hook — `...${version}` — sails through `tsc` and is EVALUATED when c12
 * imports the file: `version is not defined`, swallowed by release-it as
 * "Invalid configuration file at .release-it". release-it substitutes
 * `${version}` itself, and only in plain strings, exactly as the family's
 * `after:bump` hooks have always done. Importing the config here pulls it into
 * the program (tsc now sees it too) and fails loudly on either mistake.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';

test('the release-it configuration loads and its hooks keep ${version} literal', async () => {
  const mod = (await import('../../.release-it.js')) as {
    default: { hooks?: Record<string, string | string[]> };
  };
  const hooks = mod.default.hooks;
  assert.ok(hooks, 'the configuration exposes a hooks block');
  for (const name of ['before:github:release', 'after:release'] as const) {
    const entry = hooks[name];
    assert.ok(entry, `${name} guard is wired`);
    const command = Array.isArray(entry) ? entry[0] : entry;
    assert.ok(
      command.includes('${version}'),
      `${name} must keep \${version} literal for release-it to substitute`
    );
  }
});

// DEC-002: metadata.dateReleased is stamped from release.ts's SOURCE_DATE_EPOCH
// inside after:bump, BEFORE the render, so the build projects the new date
// instead of re-rendering the previous release's date.  The ordering is the
// contract: a hook after build.ts would leave CITATION.cff one release behind.
test('after:bump stamps metadata.dateReleased before the render', async () => {
  const mod = (await import('../../.release-it.js')) as {
    default: { hooks?: Record<string, string | string[]> };
  };
  const entry = mod.default.hooks?.['after:bump'];
  assert.ok(entry, 'after:bump is wired');
  const commands = Array.isArray(entry) ? entry : [entry];
  const dateIndex = commands.findIndex(command => command.includes('release-date.ts'));
  const buildIndex = commands.findIndex(command => command.includes('scripts/build.ts'));
  assert.ok(dateIndex >= 0, 'after:bump runs scripts/tasks/release-date.ts (DEC-002)');
  assert.ok(buildIndex >= 0, 'after:bump renders the artifact');
  assert.ok(
    dateIndex < buildIndex,
    'metadata.dateReleased must be stamped before the build projects it'
  );
});

// The bumper's TOML writer only replaces the version it finds in
// pyproject.toml, so a desynced file is skipped without an error, and nothing
// relocked uv.lock after the pyproject bump unless a `uv run` in the build
// happened to get there first. Both used to fail silently (01 shipped
// v2.7.0 with pyproject at 1.6.1; 04's v0.6.0 shipped a stale lock), so the
// hooks are pinned here where `test:build` runs them on every change.
test('after:bump guards the pyproject bump and relocks uv.lock', async () => {
  const mod = (await import('../../.release-it.js')) as {
    default: { hooks?: Record<string, string | string[]> };
  };
  const entry = mod.default.hooks?.['after:bump'];
  assert.ok(entry, 'after:bump is wired');
  const commands = Array.isArray(entry) ? entry : [entry];
  assert.ok(
    commands.includes('uv lock'),
    'after:bump must run `uv lock`: the bumper bumps pyproject.toml and the lock records the project version'
  );
  assert.ok(
    commands.some(command => command.includes('project.version')),
    'after:bump must compare pyproject.toml project.version against package.json: the bumper TOML writer skips a desynced file silently'
  );
});

// T6-adjacent: `after:release` / `before:github:release` compare EVERY row of
// the tag's checksums.txt against the bytes on disk.  `generateChecksums`
// writes one row per declared artifact PLUS `build/merged-v*.pdf` when the
// declaration asks for more than one artifact (spec §2d/§6), so the guard's
// own PDF list must name it too.  It did not: `artifactPdfs` returned only
// `resolveArtifacts()`'s PDFs, so a multi-artifact release reported
// `build/merged-v0.1.0.pdf is missing — the tag records it as (55c1f6c7…)`
// although the file existed and matched, and aborted.
//
// The rule is asserted on the PURE resolver so the same test holds in a
// single-artifact repository (the family's transition default) and in a
// multi-artifact one — the wiring is then checked against whatever THIS
// repository declares.
test('the release guard names the merged artifact of a multi-artifact declaration', async () => {
  const { releaseArtifactPdfs, releaseArtifactPdfsFrom } = await import('../tasks/verify-release.js');
  const { resolveArtifacts } = await import('../utils/artifacts.js');
  const root = join(import.meta.dirname, '..', '..');
  const previousCwd = process.cwd();
  // resolveArtifacts asserts that every declared SOURCE exists, so the
  // wiring assertion runs where the declaration lives.
  process.chdir(root);
  try {
    const version = '0.1.0';
    const one = { id: 'document', source: 'main.tex', output: 'document', keywordsPrinted: '' };
    const two = [one, { id: 'specification', source: 'spec.tex', output: 'specification', keywordsPrinted: '' }];

    // One artifact: exactly its own PDF — never a merged path no build of it
    // can satisfy (the same rule as .release-it.ts's asset globs).
    assert.deepEqual(
      releaseArtifactPdfsFrom([one], version),
      ['build/document-v0.1.0.pdf'],
      'a single-artifact declaration resolves exactly its own PDF'
    );
    // Two artifacts: both PDFs in declaration order PLUS the merged n+1
    // edition — the row checksums.txt records and the guard must walk.
    assert.deepEqual(
      releaseArtifactPdfsFrom(two, version),
      [
        'build/document-v0.1.0.pdf',
        'build/specification-v0.1.0.pdf',
        'build/merged-v0.1.0.pdf',
      ],
      'the guard walks every artifact PDF plus the merged n+1 edition, in declaration order'
    );

    // The wiring: the guard's package.json entry point applies that same
    // rule to whatever this repository declares.
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      artifacts?: Array<{ id: string; source: string; output: string; keywordsPrinted: string }>;
    };
    const declared = resolveArtifacts(pkg);
    const pdfs = releaseArtifactPdfs(pkg, version);
    assert.deepEqual(
      pdfs,
      releaseArtifactPdfsFrom(declared, version),
      'the guard derives its PDF list from this repository’s declaration'
    );
    assert.equal(
      pdfs.includes(`build/merged-v${version}.pdf`),
      declared.length > 1,
      'the merged row appears exactly when the declaration asks for more than one artifact'
    );
  } finally {
    process.chdir(previousCwd);
  }
});
