# Architecture

## Stack

- **release-it**: Semantic versioning + GitHub releases.
- **@release-it/bumper**: Synchronizes version `package.json` → `CITATION.cff`.
- **TypeScript + tsx**: Orchestration scripts (build, metadata generation).
- **Docker** (`kjarosh/latex:2024.4-full`): Reproducible LaTeX compilation via `latexmk`.
- **Metadata pipeline**: renders `.zenodo.json` and `CITATION.cff` from the `ReleaseMetadata` IR (`package.json` + `citation.csl.json`) via Native Sync.
- **Zenodo webhook**: Automatic integration from GitHub.

## Flow

```
pnpm run release
  → @release-it/bumper: updates version in package.json, CITATION.cff and pyproject.toml

  → after:bump:
    → guard: pyproject.toml project.version must equal package.json (the bumper skips a desynced file silently)
    → uv lock: resync the lockfile the pyproject bump invalidated
    → pnpm run preprint-notes, csl:check, generate:figures
    → pnpm run build: orchestration script
      → cleanup: clears the build intermediates, preserving the versioned PDFs
      → citation (syncCitationMetadata): renders CITATION.cff + .zenodo.json from the IR and regenerates src/bibliography.bib
      → compile: Docker latexmk with SOURCE_DATE_EPOCH (derived from the source content)
      → swap: verifies the render (exit 0, non-empty file, non-empty pdftotext) and
        renames it atomically onto build/document-vX.Y.Z.pdf
      → cleanup: removes previous document-v*.pdf, only after a successful swap
      → checksums: SHA256 of the PDF

  → Git: commit + tag v${version} + push

  → GitHub: Release with assets (PDF, checksums)

  → Zenodo: automatic webhook → new version + DOI
```

## Deposit

```
pnpm run deposit -- --target all
  → [offline]  IR from package.json + citation.csl.json → render payload → schema-validate
  → [offline]  resolve the release asset set (build/document-v*.pdf + checksums.txt)
  → [offline]  --dry-run stops here: the PLAN per instance, no state read, no write
  → [network]  per ENABLED instance (package.json metadata.deposits.dataverse),
               baseUrl from scripts/deposit/targets.json, token DATAVERSE_<ID>_TOKEN:
      no pid          → POST /api/dataverses/{parent}/datasets → { id, persistentId }
                        → auto-write metadata.deposits.dataverse.<ID>.pid
                          (local: write + "commit package.json"; CI: log only)
      pid + DRAFT     → reuse that draft
      pid + RELEASED  → the upload opens the next draft version (verified in
                        the Dataverse source: POST …/add → getOrCreateEditVersion)
      → GET  /api/licenses (SPDX → license id, never guessed)
      → POST /api/datasets/:persistentId/add          (release assets)
      → POST /api/datasets/:persistentId/actions/:publish?type=major
      → GET  /api/datasets/:persistentId/             (read back id, URL, version)
  → [state]    append pid + datasetVersion to deposits.json
               (workflow artifact and release summary only — never pushed to main)
```

The idempotency marker in the description (`omega-pcf mirror vX.Y.Z`) is a
second layer under the pid flow, and the marker/idempotency guard still runs
first: an already-recorded `(instance, release)` pair in `deposits.json` skips
the target outright. Which instances a repository deposits to is that
repository's own decision in `package.json` (SPEC-006 §10.6); the shared
`scripts/deposit/targets.json` carries only id → `baseUrl`.

## Reproducibility

**SOURCE_DATE_EPOCH:** the commit time of the last change to the document's sources. `scripts/utils/git.ts` runs

    git log -1 --format=%ct -- <sources>

where `<sources>` is `main.tex` plus every `.tex`, `.cls`, `.sty` and `.bib` file under `src/`, sorted by path — the same ordered set the development identifier fingerprints, and never `build/`, `checksums.txt` or `node_modules/`. Restricting the query to the sources is what closes the build loop: a commit that only lands artifacts (`build/`, `checksums.txt`, `CITATION.cff`, `.zenodo.json`, `README.md`) does not move the date, while a commit that touches a source does. A HEAD-wide `git log -1` would instead print, in the PDF it records, the commit *before* that artifact's own commit, and the next build would print another date forever. An explicitly exported `SOURCE_DATE_EPOCH` still wins; without git, or when the source set carries no history, the epoch falls back to a SHA-256 digest of the same sources mapped into a fixed window (`BASE = 2025-01-01T00:00:00Z`, `WINDOW = 2 x 365 days`).

**Printed date:** the page-1 "Last modified" date derives from that commit epoch, not the wall clock. `compile.ts` writes `build/builddate.tex` (`\def\builddate{Month D, YYYY}`) from that epoch **in UTC** (DEC-002) and the frontmatter prints `\builddate`; `\today` is never rendered. The printed date and `/CreationDate` therefore move together, and a tree rendered two days apart is byte-identical (`scripts/tests/build-date.test.ts`). The metadata dates join that guarantee: `CITATION.cff` `date-released` and `.zenodo.json` `publication_date` are projections of `package.json` `metadata.dateReleased`, so two builds on different days leave the metadata files byte-identical too (`scripts/tests/release-dates.test.ts`) — the property whose absence caused the 2026-12-16 revert.

**LaTeX primitives:** `\pdfinfoomitdate=1`, `\pdftrailerid{}`, etc. (see `main.tex`).

**Docker pinned:** `kjarosh/latex:2024.4-full` (explicit version).

The build is deterministic **and idempotent for a fixed source HEAD**: the embedded epoch is the commit time of the last source change, so rebuilding one tree yields the same PDF byte for byte, a commit that touches a source moves the date, and a commit that only lands artifacts does not. The `Last modified` date the paper prints is that epoch, never the wall clock.

**Atomic swap:** the versioned PDF is a tracked file, so it is never written in place. latexmk renders `build/main.pdf`, the render is verified (exit 0, non-empty file, non-empty `pdftotext` output) and only then renamed atomically onto `build/document-vX.Y.Z.pdf`; the previous versions are pruned afterwards. A failed build leaves the committed PDF byte-identical and removes its temporaries (`scripts/tasks/compile.ts`, pinned by `scripts/tests/atomic-pdf-swap.test.ts`).

## Structure

```
scripts/
├── build.ts              # Independent build (hook after:bump)
├── tasks/                # Atomic tasks
│   ├── checksums.ts
│   ├── citation.ts       # CITATION.cff and .zenodo.json logic
│   ├── cleanup.ts
│   └── compile.ts
├── types.ts              # TypeScript types
└── utils/
    └── git.ts            # Git utilities (getCommitEpoch)
```

## Metadata

**Source of truth:** `package.json` (identity + version) and `citation.csl.json` (references); `CITATION.cff` and `.zenodo.json` are fully derived (SPEC-006 D-4).

**Automatic Synchronization:**
- `CITATION.cff` version (via @release-it/bumper).
- `CITATION.cff` `date-released` and `.zenodo.json` `publication_date` — projected from `package.json` `metadata.dateReleased` on every build; the value itself is written once, by the release (`scripts/tasks/release-date.ts`, UTC date of `release.ts`'s stamp, DEC-002).
- `CITATION.cff` `language` (rendered from the IR by `writeCff`).
- `.zenodo.json` version and content (rendered from the same IR by `writeZenodo`, never from the CFF).

**Zenodo:** Reads `.zenodo.json` from the tag, creates a version under the same Concept DOI.

## Sources of truth

Every generated file has exactly one editable origin: edit the origin, run
`pnpm run build`, and a hand edit of a derived file is overwritten by the
next build. This table states where each chain **starts** and what it
**writes**; the detail behind rows 1–4 lives in
[`citations.md`](citations.md) §1–§2, behind row 8 in [`figures.md`](figures.md),
behind row 9 in [`usage.md`](usage.md) §Counts, behind row 10 in
[`usage.md`](usage.md) §Shared files, and the release side of rows 5–7 in
[`usage.md`](usage.md) §Versioning — it links them instead of repeating them.

| # | Chain | Source of truth (edit here) | Generator | Derived — never edit |
|---|---|---|---|---|
| 1 | Citation records | `citation.csl.json`, one hand-written record per `\bibitem` | `scripts/tasks/citation.ts` | `src/bibliography.bib` (keys renamed to the CSL ids) |
| 2 | Title, abstract, keywords, DOI | `package.json` — `description`, `metadata.abstract`, `keywords`, `metadata.doi` | `citation.ts` `buildReleaseMetadata` → `writeCff`: the IR carries them straight from `package.json` | `CITATION.cff` `title`/`abstract`/`keywords`/`doi`, then `.zenodo.json` `title`/`description` |
| 3 | Citation identity and references | `package.json` `metadata` (`authors`, `license`, `repository.url`, `language`, `resourceType`, `accessRight`, gated by `package-metadata.schema.json`); its `references` come from row 1 | `citation.ts` `buildReleaseMetadata` assembles the `ReleaseMetadata` IR from the two raw files; `writeCff` renders the whole CFF from it — no field is read back from a previous artifact (SPEC-006 D-4) | `CITATION.cff` (fully derived) and `.zenodo.json` (both rendered from the same IR) |
| 4 | README self-citation regions | `package.json` `metadata.citationKey` (and the freshly rendered `CITATION.cff`, read forward only — SPEC-006 §110; never edited by hand) | `scripts/tasks/selfcitations.ts` (idempotent: `f(f(x)) = f(x)`) | the `badge` and `citation` regions of `README.md` |
| 5 | Printed version | `package.json` `version`, clean `X.Y.Z` | `selfcitations.ts` writes the token between the `id="version"` markers of `main.tex`; `scripts/build.ts` injects `vX.Y.Z-dev@<id>` — the id derived from the source-content digest, not from HEAD — for the render and restores the source bytes; `@release-it/bumper` copies the value on release | `CITATION.cff` `version`, `pyproject.toml` `project.version`, the `Version:` token of the page-1 footnote |
| 6 | Release date of the record | `package.json` `metadata.dateReleased` — written ONCE by the release (`scripts/tasks/release-date.ts` from `release.ts`'s `SOURCE_DATE_EPOCH`, UTC date of the release instant) — and `metadata.receivedDate`, static (DEC-002) | `citation.ts` `buildReleaseMetadata` *projects* `dateReleased` into the IR (it formats, never computes, and no `Date` reads it); `selfcitations.ts` renders `receivedDate` between the `id="received"` markers of `main.tex` | `CITATION.cff` `date-released`, `.zenodo.json` `publication_date`, the `Received:` value of the page-1 footnote |
| 7 | Printed/PDF dates | the content of the render's sources (`scripts/utils/git.ts`), read in UTC | `git.ts` → `SOURCE_DATE_EPOCH`; `compile.ts` writes `build/builddate.tex` from the same epoch and passes `SOURCE_DATE_EPOCH` to latexmk (no `TZ`: pdfTeX honours the epoch for the PDF timestamps and `\today` is never rendered — DEC-002 removed the former `-e TZ=CST6`) | the `\builddate` of the page-1 footnote, the PDF `/CreationDate` |
| 8 | Figures | the generators of `scripts/figures/generators/` | `pnpm run figures` (`uv run python scripts/figures/main.py`) | the PDFs and SVGs of `images/` (<!-- counts:begin id="images-files" -->56<!-- counts:end id="images-files" --> files), byte-stable across runs |
| 9 | Counts | the measurements of the working tree (no editable origin: the Lean sources with comments stripped, the `images/` inventory) | `scripts/tasks/counts.ts` (idempotent: `f(f(x)) = f(x)`) — `pnpm run counts`, `pnpm run counts:check` inside `validate`, and `build.ts` `syncCounts()` before every render | the marked region of `docs/architecture.md` and `docs/counts.md` |
| 10 | Shared files | `scripts/shared-files.json` — the family's byte-identity manifest: every file the repositories of the family must carry unchanged, pinned with its SHA-256 (SPEC-004 §3) | `scripts/tasks/manifest.ts` — `pnpm run manifest` rewrites the hashes from the working tree, `pnpm run manifest:check` runs inside `validate` after `counts:check` | the pinned hashes themselves; a listed file edited in one repository only fails `manifest:check`, naming the file and both digests |

**A change belongs in `package.json`, not in the CFF.** Row 2 runs on
every build, so an edit of the `title` of `CITATION.cff` survives only until
the next `pnpm run build` overwrites it from `description`. Since SPEC-006 D-4
the identity fields follow the same rule: `authors`, `license` and
`repository-code` are projected from `package.json` (`metadata.authors`,
`license`, `repository.url`) on every sync, so no field of the CFF is edited
by hand — a hand edit there is a data-loss bug the next build overwrites.

**Why UTC — and why `CST6` is gone (DEC-002).** Until DEC-002 four
mechanisms pinned the project's fixed zone (UTC−06:00): `citation.ts` set
`process.env.TZ = 'CST6'` for `todayInProjectZone()`, `compile.ts` passed
`-e TZ=CST6` to latexmk, `scripts/utils/builddate.ts` applied
`PROJECT_ZONE_OFFSET_SECONDS`, and `scripts/release.ts` applied
`PROJECT_ZONE_OFFSET_HOURS`. Each was verified dead before removal — the
metadata date stopped being read from the wall clock (it is projected from
`package.json` now), the printed date stopped coming from `\today` (it is
`\builddate` from the content epoch), pdfTeX honours `SOURCE_DATE_EPOCH`
for the PDF timestamps directly, and no other consumer of the zone or the
offsets remained in the tree. Dates are now read **in UTC**: the zone of the
PDF `/CreationDate` and of git's `%ct`, so the printed day, the stamp and
the record cannot disagree by six hours. Where a date must print as
`Month D, YYYY` (page 1's `Received:`), `formatCivilDate` in
`scripts/utils/builddate.ts` assembles it from the civil date's own fields —
no zone is involved anywhere in the metadata or print path. Reference dates
parsed from `citation.csl.json` stay on the UTC path as well: they are
date-only strings anchored at UTC midnight.

**The external record is verified, never computed.** The build has no fetch
mechanism: nothing in this tree reads Zenodo. The repository's declared
dates are therefore made *stable and self-consistent* (they are projections
of `package.json`), and a divergence between them and the published record
is reported by the release verification step — never patched into the files
by a build.

**No test writes a figure.** `pnpm run figures` is the only writer of
`images/`; the suite of this repository asserts numbers, never figure
bytes, and the byte-stability contract is the double-run check documented
in [`figures.md`](figures.md) §Verifying — a figure is regenerated with the
pipeline, never produced by a test.
