# Build pipeline: owners, derived files, cleanup

| Field | Value |
|---|---|
| **document** | `docs/build-pipeline.md` |
| **status** | active |
| **version** | 1.0 |
| **date** | 2026-12-03 |
| **scope** | The dependency chain `pnpm run build` walks — which file owns which datum, which files the build derives, and what `pnpm run build:cleanup` is responsible for. |

## The chain, in one direction

Sources are never written by the build (with two declared exceptions below);
everything the build writes is reproducible from them — including the dates:
`date-released`/`publication_date` are projections of `package.json`
`metadata.dateReleased`, reproducible from the sources rather than from the
run time (before DEC-002 they came from the wall clock, which made this
claim false for the two metadata files).

### Owners (sources)

| Datum | Owner | Consumed by |
|---|---|---|
| title | `package.json` `description` | `CITATION.cff` `title` → `.zenodo.json` `title` |
| abstract | `package.json` `metadata.abstract` | `CITATION.cff` `abstract` → `.zenodo.json` `description` |
| keywords (catalog) | `package.json` `keywords` | `CITATION.cff` `keywords` → `.zenodo.json` `keywords` |
| keywords (printed) | `package.json` `artifacts[].keywordsPrinted` — ONE verbatim mirror per artifact of that source's `\keywords{…}` (documents may print different lines, so each artifact mirrors its own; parity gate: `scripts/tests/keywords-parity.test.ts` iterates the resolved list, run by `test:build`) | the PDF, page 1 |
| DOI (all-versions) | `package.json` `metadata.doi` | `CITATION.cff` `doi` |
| self-citation key | `package.json` `metadata.citationKey` | `selfcitations` → CSL notes, README regions |
| references (the whole bibliography) | `citation.csl.json` | `CITATION.cff` `references`, `src/bibliography.bib` + the per-artifact `src/bibliography/<id>.bib`, `.zenodo.json` references |
| which artifact renders what | `package.json` `artifacts[]` (`id`, `source`, `output`, `keywordsPrinted`, `figures`) | every consumer of the build — compile loop, epochs, checksums, cleanup, release assets, deposit (resolved by `scripts/utils/artifacts.ts`; an absent array ⇒ the transition default `main.tex` → `document`, spec §5) |
| root identity of the deposit (authors, `cff-version`, `message`, `license`, `repository-code`, `type`) | **`package.json`** — `metadata.authors`, `metadata.language`, `metadata.resourceType`, `metadata.accessRight`, plus `license` and `repository.url`, all gated by `scripts/schemas/package-metadata.schema.json`; `cff-version`/`message`/`type` are generator constants (SPEC-006 D-4) | `.zenodo.json` `creators` ← `metadata.authors`; `CITATION.cff` is now wholly derived from this row |
| version | the release (`release-it` bumper + `syncCitationMetadata(version)`) | `CITATION.cff` `version`, `.zenodo.json` `version` |
| release date | `package.json` `metadata.dateReleased` — written ONCE by the release (`scripts/tasks/release-date.ts` from `release.ts`'s stamp, UTC date of the release instant), projected by every build | `CITATION.cff` `date-released`, `.zenodo.json` `publication_date` |
| received date (page 1) | `package.json` `metadata.receivedDate` — static (DEC-002), never touched by a build | `selfcitations` → the `id="received"` region of `main.tex` (`\receiveddate`), checked by `selfcitations:check` |
| counts printed in the prose | measured (`pytest --collect-only`) | `docs/counts.md` + the `counts:begin/end` regions |
| selfcite version line in `main.tex` | `selfcitations` (from `package.json.version`) | the `selfcite:begin/end` region |

Two declared exceptions where the build writes a source: the `selfcite`
regions of `main.tex` (the `id="version"` token, rewritten from
`package.json.version` — the development form is injected for the render and
the source bytes restored — and the `id="received"` line, rewritten from
`metadata.receivedDate`) and the `counts:begin/end` regions (rewritten from
the measured counts).

### Derived (the build writes these; never edit them by hand)

| File | Produced by | From |
|---|---|---|
| `CITATION.cff` (fully derived) | `scripts/tasks/citation.ts` `buildReleaseMetadata` → `writeCff` | `package.json` (identity **and** the declared `metadata.dateReleased`, DEC-002) + `citation.csl.json` |
| `src/bibliography.bib` | `citation.ts` `syncBibliographies` | `citation.csl.json` (biblatex via citation-js) |
| `src/bibliography/<id>.bib` (a DECLARED multi-artifact repository) | `citation.ts` `syncBibliographies` | `citation.csl.json`, subsetted to exactly the keys that artifact's own source cites (spec §2b) |
| `.zenodo.json` | `citation.ts` `writeZenodo` | the `ReleaseMetadata` IR (`package.json` + `citation.csl.json`; `publication_date` is the declared `metadata.dateReleased`) — never from the CFF |
| `docs/counts.md` + count regions | `scripts/tasks/counts.ts` | the measured suite |
| `build/<output>-vX.Y.Z.pdf` — one per declared artifact | `compilePDF` (docker `kjarosh/latex`, atomic swap), two rounds over the declared order | that artifact's `source` + `src/bibliography.bib` + `images/` |
| `build/merged-vX.Y.Z.pdf` (more than one artifact) | `merge.ts` `mergeArtifacts` — `pdfunite` in declaration order + a content-derived trailer `/ID`, gated twice-byte-identical, page-sum and `verifyPdf` before the swap | the artifact PDFs |
| `checksums.txt` | `generateChecksums` — the last step | `sha256sum` of every artifact PDF plus the merged one (N+1 rows) |

**Precedence inside `buildReleaseMetadata`/`writeCff`** (why `CITATION.cff`
owns nothing): since SPEC-006 D-4 every field is computed from the two raw
files and no field is read back from a previous artifact — `title`,
`abstract`, `keywords`, `doi` come from `package.json`, `references` from
`citation.csl.json`, the root identity (`authors`, `license`,
`repository-code`) is projected from `package.json`, and `date-released` is
the declared `metadata.dateReleased` (a raw-file value the release writes
once; DEC-002 removed the wall-clock computation). `.zenodo.json` is
rendered from the same IR and owns nothing.

### Release artifacts

`checksums.txt` is regenerated by **every** build and only means something
next to the PDFs it hashes: the release uploads every `build/<output>-v*.pdf`
(plus `build/merged-v*.pdf` when the declaration asks for the n+1 edition) and
`checksums.txt` together as GitHub-release assets (`.release-it.ts`
`github.assets`), so the pair is the witness that the published PDF is the
built PDF — anyone recomputes `sha256sum` against the tagged file.

## The artifact list (multi-artifact build spec)

`package.json`'s top-level `artifacts[]` is the SINGLE declaration of what
this repository renders (`scripts/utils/artifacts.ts` resolves it; an absent
array resolves to the transition default, so a repository that declares
nothing builds exactly what it built before — spec §5). The rule, in every
repository of the family: **one PDF per entry of `artifacts[]`** — the entry's
`id` names the artifact, its `output` names the `build/<output>-v<version>.pdf`
stem — and, when the declaration asks for more than one artifact, the build
additionally emits `build/merged-v<version>.pdf`, the concatenated n+1 edition
described below. No repository carries its own table of documents here: the
declaration in `package.json` is the list, so this document states the rule
instead of enumerating one repository's entries.

Mechanism constants (never configuration): **two compilation rounds** over the
declared order — round 1 gives every artifact its own first-pass `.aux`, round
2 hands each a complete peer `.aux`, which is what converges the mutual
`xr-hyper` cycle — and, after the rounds, the **log gate** per artifact
(`scripts/tasks/compile.ts` `logGateProblems`): no undefined reference or
citation, no foreign `.aux`, exactly one `Output written on build/<stem>.pdf`
line, no `Float too large`. A failed gate prints the log tail and aborts
BEFORE the swap, so a half-resolved render never replaces a committed PDF.
The rename is the LAST step of the render: only after every call of both
rounds has succeeded and every gate has passed is any committed PDF
replaced — a failure in any call aborts before ANY rename, so both
committed PDFs stay untouched (spec §4's worked example) — and a failed
run removes every staging file it left behind.

Each artifact has its OWN epoch, digest and development id
(`scripts/utils/git.ts`): its source set is its own `source` plus the `src/`
walk minus every OTHER artifact's generated `.bib`, so a change made for one
document never restamps the other's `Last modified:` — both PDFs of a release
share `Version: vX.Y.Z` and may legitimately print different dates.

With more than one artifact the build then emits the **merged n+1 edition**
(`scripts/tasks/merge.ts`, spec §2d): `pdfunite` joins the artifact PDFs in
declaration order and the trailer `/ID` is rewritten from the content of the
ID-blanked body, because `pdfunite` alone is not byte-stable. Gates before the
swap: two consecutive merges byte-identical, `pages(merged) = Σ pages`, and the
same `verifyPdf` the compile uses. The merged copy is the reading/deposit
EDITION — it concatenates pages only (outlines of the parts are not merged);
the artifacts remain canonical.

## Cleanup: `pnpm run build:cleanup`

`scripts/tasks/cleanup.ts` owns every cleanup verb; `build.ts` imports only
the granular build-directory ones (it *writes* the derived files, so it must
never reset them). The command is the composition, for on-demand use after a
failed render or an interrupted release:

1. **`cleanBuildDir(buildDir, version)`** — `cleanBuildIntermediates` (all of
   `build/` except versioned PDFs) + `cleanupOldVersions` (keep every declared
   artifact's `<output>-v<package.json.version>.pdf`, plus
   `merged-v<package.json.version>.pdf` when the declaration asks for more than
   one artifact). A removed PDF that was *tracked*
   appears as a deletion in `git status`; committing it is the caller's
   decision (the family keeps the published PDFs of the declared artifacts in
   the repository).
2. **`resetGeneratedFiles(files)`** — `GENERATED_RELEASE_FILES =
   ['.zenodo.json', 'CITATION.cff', 'checksums.txt']`, reset **only those
   paths** to their committed state (`git status --porcelain` decides what is
   dirty → `git restore --source=HEAD --staged --worktree`), never a
   repository-wide checkout, never an untracked file (no committed state to
   return to).

**The nuance these two encode:** a *tracked* derived file showing as dirty is,
in practice, the residue of an incomplete release (the bump and the generated
files were written, the release never completed); resetting it to `HEAD` is
exactly the recovery. The build process itself never calls
`resetGeneratedFiles` — only the standalone command does.

## Ownership rules for contributors

1. Never hand-edit a derived file: the next `pnpm run build` overwrites it.
2. A datum with no owner above gets one before it gets a value in a derived
   file (since SPEC-006 D-4 no derived file owns anything).
3. The printed keyword line and `metadata.keywordsPrinted` move together —
   the parity gate fails otherwise, with no normalisation to hide behind.
