# Build and Release Workflow

## Daily Development

**Workflow:** LaTeX Workshop (James Yu) in VS Code
- Automatically compiles to `build/main.pdf`.
- Real-time preview on save.

**Build:**
```bash
pnpm run build
pnpm run metadata      # metadata only: re-render CITATION.cff + .zenodo.json, no LaTeX
```

The build never writes the versioned PDF in place: it renders `build/main.pdf`,
verifies the result (latexmk exit 0, non-empty file, non-empty `pdftotext`) and
renames it atomically onto `build/document-vX.Y.Z.pdf`, pruning the earlier
versions only afterwards. A failed build therefore leaves the committed PDF
byte-identical instead of deleting it; `scripts/tests/atomic-pdf-swap.test.ts`
pins that property (`pnpm run test:build`).

The date printed on page 1 derives from the commit epoch of the last change to
the sources, not the wall clock: the build writes `build/builddate.tex` from the
same epoch that stamps the PDF, so the printed date and `/CreationDate` follow
the last source change together (`scripts/tests/build-date.test.ts`).

## Counts

The numbers the documentation states about the repository — the figure
inventory of `images/` and the Lean source statistics — are **measured,
never typed** (family mechanism ported from `05-kkgt`, whose `CVR-001` §5
named the stale counts):

```bash
pnpm run counts         # rewrite the marked regions and regenerate docs/counts.md
pnpm run counts:check   # fail, with a diff, when either has drifted
```

`counts:check` runs inside `validate`, after `parity`. The mechanism follows
the `selfcitations` precedent (the family SPEC-001 §5.2): a region is delimited
by `<!-- counts:begin id="..." -->` … `<!-- counts:end id="..." -->` in prose,
and by `# counts:begin id="..."` … `# counts:end id="..."` on lines of their
own inside a code fence, where an HTML comment would print as text.
`pnpm run build` calls `syncCounts()` next to `syncSelfCitations()`, before
the render, so the PDF can never print a stale count.
`docs/counts.md` is regenerated in full and lists every counter with the
command that measures it and the regions that quote it. This repository has
no pytest suite, so it declares no suite counter.

Dated reports (`docs/reports/`) are snapshots of a moment: they are corrected
by hand with the reason recorded, never rewritten by the task.

## Shared files

Most of the build pipeline is shared by **byte, not by copy**: the
repositories of the family (`01-hilbert-polya`, `02-odd-zeta`,
`03-crystalline-worldsheet`, `04-mersenne-cr`, `05-kkgt`,
`06-law-instrument`, `07-rep-wh`) carry the
same `scripts/tasks/*.ts`, `scripts/types*`, `scripts/schemas/*`,
`scripts/utils/git.ts`, `tsconfig.json`, `.latexmkrc` and the toolchain pins.
What must stay identical is pinned in
[`scripts/shared-files.json`](../scripts/shared-files.json) — one SHA-256 per
file — and verified by `scripts/tasks/manifest.ts`:

```bash
pnpm run manifest         # rewrite the pinned hashes from the working tree
pnpm run manifest:check   # fail, naming the file and both digests, when one drifted
```

`manifest:check` runs inside `validate`, right after `counts:check`. A listed
file is a **family** file: changing it in one repository only fails the gate.
A deliberate change is ported to every repository, `pnpm run manifest`
refreshes the manifest in each one, and the refreshed manifest is committed
together with the change; a file that legitimately stops being shared moves to
the manifest's `excluded` table with its reason, again across the repositories of
the family, so the manifest's `files` table stays byte-identical family-wide — `excluded`
is the one per-repository table, since it may only name files the repository carries.

The `excluded` table is part of the contract, not a footnote: `package.json`
is the per-repository identity root (asserted by `identity-parity`, run by `test:build`), and `CITATION.cff`
is excluded for the same per-repository reason while having become a wholly
derived artifact (SPEC-006 D-4, gated by `identity-parity`), `.zenodo.json`
for the same reason (rendered from the same IR, never from the CFF),
`pyproject.toml` and `uv.lock` are the per-repository dependency sets,
`scripts/tasks/counts.ts` is a per-repository counter table by design,
`docs/generated/witness-inventory.md` is this repository's own census, and
the manifest never lists itself. Each exclusion names its measured reason
where a file was evaluated and rejected. `scripts/build.ts` joined `files`
when the two sides were unified (2026-11-21): `01`–`04` now call
`syncCounts()` beside `syncSelfCitations()` exactly as `05` does, so the
entry point is byte-identical family-wide and pinned like the rest.

The design follows the checksum-manifest pattern (`sha256sum -c` over a
versioned list) and the lockfile philosophy — pin the bytes, fail loudly on
drift, update the pin in the same commit as the change — rather than a runtime
integrity layer: background and sources are recorded in
the family SPEC-004
§3.1 (`05-kkgt/docs/specs/20261120_SPEC-004_family_build_alignment_and_version_scheme.md`).

## Commits

Every repository of the family follows [Conventional Commits](https://www.conventionalcommits.org/)
with **English subject lines** (the documentation-language rule is
`docs/citations.md` §6):

```
<type>(<scope>): <description>
```

**Types used in the family:**

| type | meaning | example from this repository |
|---|---|---|
| `feat` | new content or capability | `feat(ci): add Zenodo upload workflow via REST API` |
| `fix` | a defect: manuscript markup, frontmatter, scripts, figures | `fix(frontmatter): group amsart address and email blocks by institution` |
| `docs` | documentation only — reports, specs, guides | `docs: propagate the family witness contract, rationale and grammar` |
| `test` | the suite: tests and their fixtures | — |
| `refactor` | structure changes with no behaviour change | `refactor(metadata): centralized abstracts in package.json and removed script-based sanitization` |
| `style` | formatting that changes no rendered meaning | `style(bibliography): uniform initial-form author names in references (giveninits)` |
| `chore` | tooling, metadata, dependencies | `chore: release v2.5.4` |
| `revert` | reverts | `revert(ci): remove GitHub Actions Zenodo upload workflow` |

**Scopes** name the surface that changed: `manuscript`/`tex` (the manuscript
body), `frontmatter` (title block, dates, authors), `citation`/`citations`/`bib`
(the bibliography and its metadata), `tests`, `figures`, `metadata`, `lean`,
`build`/`pipeline`/`scripts`, `ci`/`zenodo`/`release`. The type must match the
content: `docs` never carries a manuscript edit, `fix` never carries new
content — a wrong type is a defect of the record, not a style preference.

**Rules:** subject in English, imperative, no trailing period; the body
explains *why*; `!` after the type or scope marks a breaking change
(`feat(api)!: …`); one concern per commit, with the gates green at every
commit.

**Version bump mapping** — which commit cuts a release is decided in
`.release-it.ts` by the official [`conventionalcommits` preset]
(`bumpStrict: true` plus the per-type `hidden` flag), never by a
hand-written table:

| commit shape | bump |
|---|---|
| `feat!`, `feat(<scope>)!`, or a `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer on any type | **major** |
| `feat`, `feature` | **minor** |
| `fix` | **patch** |
| `docs`, `chore`, `test`, `build`, `refactor`, `perf`, `ci`, `style`, `revert` | **no release** — the commits stay in git history, and the same `hidden` flag keeps them out of `CHANGELOG.md` |
| no commits since the last tag | **no release** |
| a type outside the convention | **patch**: the preset counts any undeclared type as a possible fix |

[`conventionalcommits` preset]: https://www.npmjs.com/package/conventional-changelog-conventionalcommits

`hidden` is a single preset flag serving both the recommendation and the
changelog, so the sections a release renders are `Features` and `Bug Fixes`
(a `BREAKING CHANGE` commit is rendered whatever its type carries). Worked
example: the v168 merge commit `feat(paper)!:` carrying a `BREAKING CHANGE:`
footer is a **major**.

**Changelog:** `@release-it/conventional-changelog` renders `CHANGELOG.md`
from these subjects at each release.

## Versioning

- **Standard:** [Semantic Versioning](https://semver.org) — `vX.Y.Z`
  (major.minor.patch), where `feat` → minor, `fix` → patch,
  `BREAKING CHANGE`/`!` → major, as declared in the commit subjects above,
  and **every other type (`docs`, `chore`, `test`, `build`, `refactor`,
  `perf`, `ci`, `style`, `revert`) cuts no release at all** — the bump is
  read from `.release-it.ts` (official `conventionalcommits` preset) by the
  table in §Commits, not from a hand-written mapping.
- **Single source:** the `version` field of `package.json`.
- **Synchronization chain:** `release-it` bumps `package.json` →
  `@release-it/bumper` writes the same value into `CITATION.cff` →
  the `after:bump` hook `scripts/tasks/release-date.ts` stamps
  `metadata.dateReleased` with the UTC date of the same release instant
  `release.ts` exported as `SOURCE_DATE_EPOCH` (DEC-002; before the next
  release the field holds the last release's date) →
  `citation.ts` regenerates `CITATION.cff` (including `date-released`) and
  `.zenodo.json` (including `publication_date`) from the ReleaseMetadata IR
  — those two dates being projections of `metadata.dateReleased`, never
  recomputed by a build → the GitHub release
  carries the tag → **Zenodo archives exactly this version** under the
  repository's Concept DOI (one DOI per version, one Concept DOI for all of
  them). Zenodo therefore consumes the same string the repository declares;
  the pipeline detail lives in [architecture.md](architecture.md), and the
  row-by-row chain (source → generator → derived file) in
  [architecture.md §Sources of truth](architecture.md#sources-of-truth).
- **Two printed forms (SPEC-004, amended 2026-12-02).** The page-1 line
  prints the *release* identifier `vX.Y.Z` on the release path and a
  *development* identifier `vX.Y.Z-dev@<id>` (`…-dirty` while the render's
  sources differ from HEAD) on every other build. The development identifier
  derives from the source content, not from the commit: `<id>` is the leading
  hex of a SHA-256 digest over the enumerated sources (`scripts/utils/git.ts`;
  the epoch is the last commit touching that same set), so the same tree
  prints the same id before and after the commit that records it, and
  `-dirty` compares the working-tree digest against HEAD's (a change outside
  the render — a document, a script — never marks it). `scripts/tests/dev-identifier.test.ts` pins the property
  (`pnpm run test:build`). The string is display-only: it never enters
  `package.json`, `CITATION.cff`, `.zenodo.json`, the changelog, any tag,
  **nor `main.tex` in git** — `scripts/build.ts` injects it for the render and
  restores the original bytes, so the committed token is always the clean
  `vX.Y.Z` of `package.json`. `selfcitations:check` fails when the committed
  token is not that clean form (a wrong base such as `v9.9.9`, or any
  `-dev@<id>` suffix in git), so a committed tree stays green at rest.
  `.release-it.ts` guards the release side with a `before:init` check that
  `package.json.version` is a clean `X.Y.Z`.
- **The paper prints it.** The page-1 footnote of the family is standardised
  as:

  ```latex
  \renewcommand{\datename}{}
  % selfcite:begin id="received"
  \def\receiveddate{\textbf{Received:} <Month D, YYYY>; } % \def\receiveddate{} while the field is blank
  % selfcite:end id="received"
  \date{\receiveddate\textbf{Last modified:} \builddate; \textbf{Version:} \texttt{vX.Y.Z}}
  ```

  which renders `Received: <Month D, YYYY>; Last modified: <builddate>; Version:
  vX.Y.Z.` — with only the identifier in monospace: the labels stay
  `\textbf`, `Version: ` itself is not typed, and the token sits inside
  `\texttt{…}`. The WHOLE `Received: <date>; ` prefix — label, value and
  separator — lives inside `\receiveddate`, and the `\date` line types no
  `;` after it; `\datename` therefore stays empty, because amsart prefixes
  the footnote with it (`\@setdate = \datename\ \@date`) and would otherwise
  print the label twice. While `metadata.receivedDate` is the empty string
  (no deposit yet) the region is empty too and page 1 prints no `Received:`
  at all — no label, no orphan punctuation.
  Inside the `selfcite` markers both values are owned by `package.json` —
  the Received date by `metadata.receivedDate` (static; DEC-002), the
  version by `version` — and checked by `pnpm run selfcitations:check`, so
  the printed Received, the printed version, the committed values and the
  version archived by Zenodo
  cannot diverge; that check (and `parity`) also fails when the token sits
  outside `\texttt{…}`, and `pnpm run selfcitations` wraps it back.

## Release

```bash
pnpm run release         # Full release: bump → build → tag → GitHub → Zenodo
pnpm run release:dry-run # Preview without changes
```

Both go through `scripts/release.ts`, which fixes one timestamp **before**
`release-it` runs and hands it to four places at once: `SOURCE_DATE_EPOCH`
(what the render prints and stamps into the PDF), `GIT_AUTHOR_DATE` and
`GIT_COMMITTER_DATE` (the times of the `chore: release vX.Y.Z` commit), and
— through the `after:bump` hook `scripts/tasks/release-date.ts` —
`package.json` `metadata.dateReleased`, the **UTC date** of that same
instant, which every build then projects into `CITATION.cff`
`date-released` and `.zenodo.json` `publication_date` (DEC-002). The
release artifact is rendered in `after:bump`, *before* that commit exists, so
a render that asked git for the date of its sources would print the previous
source commit — a date a rebuild at the tag could never reproduce, because the
release commit itself edits `main.tex`. Writing the commit time here makes the
two agree by construction: at the tag, the epoch derived from the sources *is*
the epoch the render used, and the released PDF rebuilds byte for byte.


### Non-interactive by design

`pnpm run release` passes `--ci` to release-it (in `scripts/release.ts`), so the
four confirmations — commit, tag, push, create release — never appear: the
release runs as one continuous sequence at machine speed, and the version comes
from `getIncrementedVersionCI` of the conventional-changelog plugin, determined
by the commits.  Those confirmations exist only in interactive mode, and their
waiting time was the window in which a rebuild could replace the artifact that
`github.assets` uploads (04-mersenne-cr v0.5.0 published `v0.5.0-dev@<id>-dirty`
on 2026-12-04 while the tag carried the clean version).  An explicit `--no-ci`
restores the prompts if they are ever wanted.

Two guards bracket the GitHub step; both compare the on-disk artifact against
the tag's own `checksums.txt`, locally and without network access:

- `before:github:release` — aborts **before** the release is created and the
  assets uploaded, if the working tree no longer matches the tag;
- `after:release` — verifies the same after the fact and prints the recipe.

Even at machine speed the rule stands: no ordinary `pnpm run build` in the
repository while a release is in flight — the window is seconds rather than
minutes, and the guards enforce it.

If a guard fails, or a GitHub step was retried after a delay, the tag is the
release: re-upload it from git, never from a rebuilt working tree.

```bash
git show vX.Y.Z:build/document-vX.Y.Z.pdf > /tmp/document-vX.Y.Z.pdf
git show vX.Y.Z:checksums.txt > /tmp/checksums.txt
gh release upload vX.Y.Z /tmp/document-vX.Y.Z.pdf /tmp/checksums.txt --clobber
```

The native release-it equivalent for an existing tag is
`release-it --no-increment --no-git --github.update --github.assets=…`.


## Deposit

`pnpm run deposit` mirrors every release to Figshare (SPEC-006 §6, Phase 2)
and to the Dataverse instances this repository is **enabled** to deposit to
(Phase 3):

```bash
pnpm run deposit -- --dry-run --target all   # validate + print the plan, no network
pnpm run deposit -- --target all             # figshare + every enabled instance
pnpm run deposit -- --target dataverse:HARVARD
```

The GitHub Action (`.github/workflows/deposit.yml`, in the repositories that
carry it) runs this same module on `release: published`, so a manual replay
reproduces the CI deposit. A target without a token (`DATAVERSE_<ID>_TOKEN`
in the gitignored `.env` locally, a repository secret in CI) is skipped with a
warning, never a failure.

### Dataverse configuration (SPEC-006 §10.6)

| Where | What |
|---|---|
| `package.json` `metadata.dataverseSubject` | **Required** base subject of every Dataverse payload: one of the 14 values of the standard citation block (`Agricultural Sciences` … `Other`), verified live against `GET /api/metadatablocks/citation`. |
| `package.json` `metadata.deposits.dataverse` | The **enabled** instances. Key = instance id (`HARVARD`, `DATAVERSENL`, …); value = `parent` (the collection alias the dataset lives under — required), `pid` (the dataset's `doi:…`) and `subject` (optional override of `dataverseSubject` for that instance only; the value must exist in the target instance's own controlled vocabulary). |
| `scripts/deposit/targets.json` | The catalog only: instance id → `baseUrl` (and display name). The `parent` deliberately does not live there — it is a per-repository decision, not a property of the instance's software. |
| `.env` / GitHub Secrets | One token per instance: `DATAVERSE_<ID>_TOKEN`. |

An instance that is in `targets.json` but not in
`metadata.deposits.dataverse` is **not deposited to**: `--target dataverse`
and `--target all` iterate the enabled set, and `--target dataverse:<ID>`
fails offline with the package.json field that enables it.

### Versioned records

One dataset per repository per instance — one DOI, versioned release after
release:

1. **No `pid`** (first release): the adapter creates the dataset under
   `parent`, **auto-writes** the assigned `persistentId` into `package.json`
   `metadata.deposits.dataverse.<ID>.pid` and logs
   `✓ pid assigned: doi:… — commit package.json`. In CI there is nobody to
   commit, so the pid is logged with the same instruction and never written —
   and never a failure. The operator commits the file; from then on every
   release versions *that* dataset.
2. **`pid` configured**: the adapter reads the version state with one
   `GET /api/datasets/:persistentId/` — a `DRAFT` is reused (upload +
   publish), a `RELEASED` opens the next draft (the upload
   `POST /api/datasets/:persistentId/add` creates it, verified in the
   Dataverse source), an `IN_REVIEW` draft is reused with a warning. A pid
   the instance does not know hard-fails naming the field to repair:
   `pid doi:… not found on HARVARD — fix metadata.deposits.dataverse.HARVARD.pid`.
3. **Publish is `type=major`**, which Dataverse requires once files changed:
   *"If files were added or removed … you must agree to publish the draft as
   a major version"* (guides.dataverse.org, §Dataset Versions).
4. **A repository that already deposited to an instance without carrying its
   pid hard-fails** instead of creating a second dataset — the pid is the
   record of *which* dataset is ours.

The append-only `deposits.json` records `pid` and `datasetVersion` (the
instance's own `major.minor`) next to the release `version`, the deposit id,
the DOI and the uploaded file ids. A dry run never reads instance state: it
prints `create new dataset under {parent}` or
`new version on {pid} (version state checked at run time)` from the
configuration alone.

## Installation

```bash
pnpm install
```

**Requirements:** Node.js 20+, pnpm 9+, Docker.
