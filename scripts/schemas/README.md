# Schemas

Checked-in JSON Schemas the build validates against. Two kinds: **vendored**
copies of external schemas, pinned by content hash so a silent upstream drift
cannot slip through; and **authored** schemas that define the family's own
raw-file contracts (SPEC-006). Both exist so `pnpm run build` never reaches
the network.

## `csl-data.json`

CSL-JSON input data (`citation.csl.json`). Validated by
`pnpm run csl:check` (`scripts/tasks/csl-validate.ts`), which the build and the
release `before:init` hook also run.

| Field | Value |
|---|---|
| Upstream | `citation-style-language/schema` |
| Path | `schemas/input/csl-data.json` |
| Tag | **v1.0.2** |
| URL | https://raw.githubusercontent.com/citation-style-language/schema/v1.0.2/schemas/input/csl-data.json |
| `$id` | https://resource.citationstyles.org/schema/v1.0/input/json/csl-data.json |
| Draft | `http://json-schema.org/draft-07/schema#` |
| Bytes | 12166 |
| sha256 | `257f86d4c3f19e15c7208657512ad4c9559a3b0d83b03360ed006c5f02d2977c` |
| Retrieved | 2026-12-02 |

v1.0.2 is the released data schema: root is an array, each item requires
`type` and `id`, `additionalProperties` is `false`, and `type` is an enum of 45
CSL types. It is byte-for-byte the upstream file — no local edits.

The schema carries its own severity split in `scripts/tasks/csl-validate.ts`:
`enum` and `additionalProperties` are errors, everything else is a warning
unless `--strict` is passed.

## `cff-schema.json`, `zenodo-schema.json`

`cff-schema.json` is the Citation File Format 1.2.0 schema; `zenodo-schema.json`
is the local projection of the Zenodo deposit contract (no official JSON Schema
is published for it). Both are consumed by `scripts/tasks/citation.ts`.

## `package-metadata.schema.json` (authored, not vendored)

The contract for the `metadata` block of `package.json` — the raw home of the
work's identity under SPEC-006 D-4 (authors, title/abstract, DOI, language,
resource type, Dataverse subject and deposit configuration, access right).
Authored by the family: no external body
publishes a schema for "a paper's identity inside package.json", which is
exactly the gap SPEC-006 fills by extending npm's documented free-form field
with a strict, gated structure.

Consumed by `scripts/tasks/citation.ts` (fails the sync before anything is
deleted or written) and by `scripts/tests/identity-parity.test.ts` (the
`pnpm run validate` gate). Types are generated from it by
`scripts/generate_types.ts` into `PackageMetadata`. Draft `draft-07`,
`additionalProperties: false`; its vocabulary reuses the CFF 1.2 person and
license shapes so the projection to `CITATION.cff` is a copy, not a
translation.

Two Dataverse fields are part of this contract (SPEC-006 §10.6):

- `dataverseSubject` — **required**, one of the 14 controlled-vocabulary
  values the standard citation metadata block ships with (verified live
  against `GET /api/metadatablocks/citation`). It replaced the adapter's
  `resourceType → subject` map: the subject is an explicit decision of the
  repository, not a derivation.
- `deposits.dataverse` — optional; one key per ENABLED instance
  (`^[A-Z][A-Z0-9]*$`, the same fragment the secret name is built from) with
  `parent` (the collection alias, required), `pid` (the dataset's `doi:…`,
  auto-written by the adapter after the first create and required from the
  second release on) and `subject` (an optional override of
  `dataverseSubject` for that instance — its vocabulary must exist on the
  target instance).

## `figshare-article.schema.json` (authored, not vendored)

The mirror payload of SPEC-006 §6, Phase 2: what `scripts/deposit` posts to
Figshare's `POST /account/articles`. Figshare publishes no JSON Schema for its
REST bodies, so the family authored this projection of the OpenAPI
`ArticleCreate` schema (typing source: `https://docs.figshare.com/swagger.json`),
restricted to the fields the mirror renders and closed with
`additionalProperties: false` — a field the target does not know fails the
build, not the deposit.

Consumed by `scripts/deposit/figshare.ts`: the payload is validated BEFORE any
network call (SPEC-006 §8.4 — a payload that fails validation deposits
nothing), so an unmapped `metadata.resourceType`, a malformed ORCID or a
guessed license id stops here instead of at the target. Draft `draft-07`.
`defined_type` is the target's STRING vocabulary (the numeric `item_type` 12
is a search parameter and is never posted to the create body), and `license`
is the integer Figshare's `GET /licenses` returns for the SPDX id of
`package.json` — resolved live at deposit time and omitted when there is no
exact match, never hardcoded.

## `dataverse-dataset-schema.json` (vendored, not authored)

The dataset body of SPEC-006 §6, Phase 3: what `scripts/deposit/dataverse.ts`
posts to an instance's `POST /api/dataverses/{parent}/datasets`. Unlike
Figshare, Dataverse **does** publish a JSON Schema for it — the guide ships the
minimal `dataset-schema.json`, and every installation serves a *customized*
copy of the same document from the dynamic endpoint
`GET /api/dataverses/{parent}/datasetSchema` (which needs the "Add Dataset"
permission on that collection).

| Field | Value |
|---|---|
| Upstream | `guides.dataverse.org` — the guide's own `dataset-schema.json` download |
| URL | https://guides.dataverse.org/en/latest/_downloads/ab4ac623c90fddf2403f91369a0d306d/dataset-schema.json |
| Bytes | 4822 |
| sha256 | `565b2d752419c0890d764be80792c6b27aed5317828b1c5f6cc04b328a578477` |
| Retrieved | 2026-12-08 |
| Declared draft | `http://json-schema.org/draft-04/schema#` |

Byte-for-byte the upstream file — no local edits. It constrains the shape
every Dataverse installation agrees on (`datasetVersion.metadataBlocks.citation`
with `minItems: 5` and one `contains`-check each for `title`, `author`,
`datasetContact`, `dsDescription`, `subject`) while leaving controlled
vocabularies and per-collection required fields to the instance.

The declared `$schema` is dropped at compile time (both here and for the live
instance schema): the file uses `contains` and `const`, which draft-04 does not
even define, so the family's `ajv` compiles it as-is — the same instance every
other schema in this directory uses. Nothing else in the file is
dialect-specific.

Consumed by `scripts/deposit/dataverse.ts` as the **offline** §8.4 gate — a
payload that fails it never reaches the network — and then re-checked against
the instance's own `datasetSchema` before the first state-changing call, which
is the §6 "instance's own JSON Schema (dynamic endpoint)". An instance that
answers `404` there is reported and the vendored gate stands; an instance
schema that rejects the payload stops the deposit.
