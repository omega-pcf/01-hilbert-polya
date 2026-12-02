# Vendored schemas

Checked-in copies of the external JSON Schemas the build validates against.
They are vendored so `pnpm run build` never reaches the network, and they are
pinned by content hash so a silent upstream drift cannot slip through.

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