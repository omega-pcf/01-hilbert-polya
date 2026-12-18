import { readFileSync } from 'fs';
import type { Config } from 'release-it';

/**
 * The GitHub release's assets, derived at config load from package.json's
 * `artifacts` array (multi-artifact build spec §6): one glob per declared
 * artifact PDF plus the checksum file.  A repository without the array
 * resolves the transition default (`document`), so the expression is
 * self-contained — it never interpolates `${version}` into a path the build
 * derives itself, and the upload always matches what `pnpm run build` wrote.
 */
const releaseAssets: string[] = [
  ...((): string[] => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const declared = Array.isArray(pkg.artifacts)
      ? pkg.artifacts.filter((a: { output?: string }) => a && a.output)
      : [];
    const outputs = declared.length > 0 ? declared : [{ output: 'document' }];
    return [
      ...outputs.map((artifact: { output: string }) => `build/${artifact.output}-v*.pdf`),
      // The merged n+1 edition (spec §2d) exists only when the declaration
      // asks for more than one artifact; a single-artifact repository must
      // not advertise a glob no build of it can satisfy.
      ...(declared.length > 1 ? ['build/merged-v*.pdf'] : []),
    ];
  })(),
  'checksums.txt',
];

export default {
  git: {
    commitMessage: 'chore: release v${version}',
    tagName: 'v${version}',
    requireCleanWorkingDir: true,
    requireBranch: 'main',
    requireUpstream: true,
    push: true,
    commit: true,
    tag: true,
    addUntrackedFiles: true,
  },
  github: {
    release: true,
    releaseName: 'v${version}',
    assets: releaseAssets,
  },
  npm: {
    publish: false,
  },
  hooks: {
    'before:init': [
      // SPEC-004 §2 guardrail (a): a suffixed package.json.version must fail
      // the release before anything is written.
      `node --input-type=commonjs -e "const v=JSON.parse(require('fs').readFileSync('package.json','utf8')).version;if(!/^\\d+\\.\\d+\\.\\d+$/.test(v)){console.error('before:init: package.json.version must be a clean X.Y.Z, got '+v);process.exit(1)}"`,
      // The CSL input is the bibliography's source of truth: a release must
      // not be cut from a citation.csl.json the schema rejects.
      'pnpm run csl:check',
    ],
    // The version is already bumped here, so the preprint note written by
    // `preprint-notes` carries the version being released — the same number
    // the tag will name, `CITATION.cff` will record and page 1 will print.
    // (In `before:init` package.json still holds the outgoing version, so the
    // note would state the previous release; that is why this runs after the
    // bump and before the render.)  The schema gate runs again on the edited
    // input: the note must not be able to smuggle in an invalid record.
    'after:bump': [
      // The bumper already rewrote pyproject.toml's project.version in the
      // bump phase — but its TOML writer is a regex that only fires when the
      // PRE-bump version string is present in the file, so a desynced
      // pyproject is skipped SILENTLY (01-hilbert-polya sat at 1.6.1 through
      // v2.7.0; 02-odd-zeta at 0.1.0). Fail the release here, before the
      // commit and the tag, instead of shipping versions that disagree.
      `node --input-type=commonjs -e \"const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json','utf8')).version;const q=((fs.readFileSync('pyproject.toml','utf8').match(/version[^\\\\d]*(\\\\d+\\\\.\\\\d+\\\\.\\\\d+)/)||[])[1]||'');if(q!==p){console.error('after:bump: pyproject.toml project.version is '+q+' but package.json.version is '+p+' — the @release-it/bumper TOML writer skips silently when the pre-bump version is absent; fix pyproject.toml, run uv lock, re-release');process.exit(1)}\"`,
      // The pyproject bump invalidates uv.lock (the lock records the project's
      // own version), so relock it here: the release commit then carries a
      // lockfile that agrees with pyproject.toml. Previously this only
      // happened by accident, whenever a `uv run` inside the build happened
      // to relock first — 04-mersenne-cr's v0.6.0 shipped without it.
      'uv lock',
      'pnpm run preprint-notes',
      'pnpm run csl:check',
      // DEC-002: stamp package.json metadata.dateReleased with the UTC date of
      // the release instant (release.ts's SOURCE_DATE_EPOCH) BEFORE the render,
      // so the build below projects the new date into CITATION.cff and
      // .zenodo.json instead of re-rendering the previous release's date.
      'pnpm exec tsx scripts/tasks/release-date.ts',
      'pnpm run generate:figures',
      `pnpm exec tsx scripts/build.ts ${'${version}'}`,
    ],
    // The asset upload reads build/document-v*.pdf from the WORKING TREE, so a
    // rebuild landing while the GitHub step runs ships a post-render PDF
    // (04-mersenne-cr v0.5.0 published `v0.5.0-dev@<id>-dirty` this way while
    // the tag carried the clean version). Both guards below compare the
    // on-disk artifact against the tag's own checksums.txt — locally, no
    // network — and fail with the re-upload recipe on divergence. Commands
    // stay SINGLE-QUOTED: release-it substitutes ${version} itself, and a
    // backtick template would evaluate it at config load (ReferenceError),
    // which c12 swallows as "Invalid configuration file".
    // Preventive form of the same check: it runs after the git plugin's
    // commit/tag/push (so the tag exists locally) and aborts BEFORE the
    // GitHub release is created and its assets uploaded.
    'before:github:release': ['pnpm exec tsx scripts/tasks/verify-release.ts ${version}'],
    'after:release': ['pnpm exec tsx scripts/tasks/verify-release.ts ${version}'],
  },
  plugins: {
    '@release-it/bumper': {
      in: 'package.json',
      out: [
        {
          file: 'CITATION.cff',
          path: 'version',
          type: 'text/yaml',
        },
        {
          file: 'pyproject.toml',
          path: 'project.version',
          type: 'text/toml',
        },
      ],
    },
    '@release-it/conventional-changelog': {
      infile: 'CHANGELOG.md',
      // Canonical Conventional Commits bump mapping, family-wide (the table
      // with an example lives in docs/usage.md §Commits):
      //   `feat!` / `BREAKING CHANGE:` footer -> major
      //   `feat`                              -> minor
      //   `fix`                               -> patch
      //   every other type                    -> NO release
      // `bumpStrict` is the official preset switch for that last row: a type
      // marked `hidden` never recommends a version, so a range holding only
      // docs/chore/test/build/refactor/perf/ci/style/revert (or no commits at
      // all) cuts no release, while `!` and the BREAKING CHANGE/BREAKING-CHANGE
      // footers stay major whatever the type carries. One flag serves both the
      // recommendation and the changelog sections: a hidden type also stays out
      // of CHANGELOG.md (breaking commits are rendered regardless), and the
      // release commit `chore: release v${version}` therefore never triggers
      // the next patch by itself. The table below is the preset's own default
      // type list; `perf` and `revert` are the two entries this family hides
      // beyond those defaults, because only feat/fix release here. A type
      // outside this table (unknown to the convention) still falls back to
      // patch — the preset counts any non-hidden type as a possible fix.
      preset: {
        name: 'conventionalcommits',
        bumpStrict: true,
        types: [
          { type: 'feat', section: 'Features' },
          { type: 'feature', section: 'Features' },
          { type: 'fix', section: 'Bug Fixes' },
          { type: 'perf', section: 'Performance Improvements', hidden: true },
          { type: 'revert', section: 'Reverts', hidden: true },
          { type: 'docs', section: 'Documentation', hidden: true },
          { type: 'style', section: 'Styles', hidden: true },
          { type: 'chore', section: 'Miscellaneous Chores', hidden: true },
          { type: 'refactor', section: 'Code Refactoring', hidden: true },
          { type: 'test', section: 'Tests', hidden: true },
          { type: 'build', section: 'Build System', hidden: true },
          { type: 'ci', section: 'Continuous Integration', hidden: true },
        ],
      },
      tagPrefix: 'v',
    },
  },
} satisfies Config;
