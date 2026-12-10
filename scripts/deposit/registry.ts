/**
 * `deposits.json` — the append-only deposit state of SPEC-006 §7.
 *
 * Shape: `{ description, entries[] }` with one entry per (target, version):
 * target, version, deposit id, DOI, timestamp, and the files that landed.
 *
 * Ownership rules this module enforces rather than documents:
 *   - append-only: an entry for an existing (target, version) pair is a
 *     programming error, so `appendEntry` refuses it instead of silently
 *     rewriting history;
 *   - the GitHub Action writes the file as a workflow artifact and into the
 *     release summary — it NEVER pushes it back to `main` (no machine→repo
 *     commits, no trigger loops);
 *   - a deposit replayed locally is committed by a human through the normal
 *     flow, which is why the file is tracked and not gitignored.
 *
 * The write is atomic (temp file + rename): a crash mid-append must not
 * leave a half-written registry behind the gate that reads it.
 *
 * A target is either the single Figshare mirror (`figshare`, Phase 2) or a
 * Dataverse INSTANCE (`dataverse:<ID>`, Phase 3) — Dataverse is self-hosted
 * software, so one adapter serves every instance of the catalog in
 * `scripts/deposit/targets.json` and each one records its own entry.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';

export const REGISTRY_PATH = 'deposits.json';

export const FIGSHARE_TARGET = 'figshare' as const;

/** Every Dataverse instance registers under `dataverse:<ID>` (targets.json). */
export const DATAVERSE_TARGET_PREFIX = 'dataverse:';

export type DepositTarget = typeof FIGSHARE_TARGET | `dataverse:${string}`;

export interface DepositFileRecord {
  name: string;
  id: number;
  /**
   * The checksum the record carries. Figshare computes md5 client-side and
   * requires it on the initiate call, so its entries store it; Dataverse
   * checksums files server-side and the adapter does not invent one, so its
   * entries omit the field.
   */
  md5?: string;
}

export interface DepositEntry {
  target: DepositTarget;
  version: string;
  depositId: number;
  /**
   * Dataverse only: the dataset's persistentId EXACTLY as the instance knows
   * it (`doi:…`) — the value package.json `metadata.deposits.dataverse[ID].pid`
   * must carry (SPEC-006 §10.6). `doi` stays the family's bare form for the
   * citation records; `pid` is the configured, doi-prefixed handle.
   */
  pid?: string;
  /**
   * Dataverse only: the dataset version the deposit landed as (`major.minor`,
   * e.g. `2.0`), read back after the publish — `version` above is the RELEASE
   * version of the repository, not the dataset's own version number.
   */
  datasetVersion?: string;
  doi?: string;
  url?: string;
  timestamp: string;
  files?: DepositFileRecord[];
  /**
   * Dataverse only: `published` when the instance released the dataset,
   * `pending-review` when its review workflow accepted the publish request
   * instead (SPEC-006 §6 Phase 3 — a gated instance is reported, not failed).
   */
  status?: 'published' | 'pending-review';
}

export interface DepositRegistry {
  description: string;
  entries: DepositEntry[];
}

const DESCRIPTION =
  'Append-only deposit state (SPEC-006 §7): one entry per target and version, with the ' +
  'deposit id, DOI and timestamp. The GitHub Action publishes this file as a workflow ' +
  'artifact and in the release summary — it is never pushed to main; a locally replayed ' +
  'deposit is committed by a human through the normal flow.';

/**
 * The provenance line every mirror carries, so the idempotency guard can tell
 * "this version was already deposited" from "another work with the same title".
 * Shared by all adapters: it must be byte-identical wherever it lands.
 */
export function mirrorMarker(version: string): string {
  return `omega-pcf mirror v${version}`;
}

export function emptyRegistry(): DepositRegistry {
  return { description: DESCRIPTION, entries: [] };
}

function isTarget(value: unknown): value is DepositTarget {
  return (
    value === FIGSHARE_TARGET ||
    (typeof value === 'string' && value.startsWith(DATAVERSE_TARGET_PREFIX) && value.length > DATAVERSE_TARGET_PREFIX.length)
  );
}

function isEntry(value: unknown): value is DepositEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<DepositEntry>;
  return (
    isTarget(entry.target) &&
    typeof entry.version === 'string' &&
    typeof entry.depositId === 'number' &&
    typeof entry.timestamp === 'string'
  );
}

/** Read the registry, failing loudly on anything that is not the documented shape. */
export function readRegistry(path: string = REGISTRY_PATH): DepositRegistry {
  if (!existsSync(path)) return emptyRegistry();
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<DepositRegistry>;
  if (!Array.isArray(parsed.entries)) {
    throw new Error(`${path} has no "entries" array — repair it by hand; it is append-only state`);
  }
  const invalid = parsed.entries.findIndex(entry => !isEntry(entry));
  if (invalid !== -1) {
    throw new Error(`${path} entry #${invalid} is not a deposit record (target/version/depositId/timestamp)`);
  }
  return { description: parsed.description ?? DESCRIPTION, entries: parsed.entries as DepositEntry[] };
}

export function findEntry(
  registry: DepositRegistry,
  target: DepositEntry['target'],
  version: string
): DepositEntry | undefined {
  return registry.entries.find(entry => entry.target === target && entry.version === version);
}

/** Append one entry, refusing to duplicate a (target, version) pair. */
export function appendEntry(entry: DepositEntry, path: string = REGISTRY_PATH): DepositRegistry {
  const registry = readRegistry(path);
  if (findEntry(registry, entry.target, entry.version)) {
    throw new Error(
      `${path} already records ${entry.target} ${entry.version} — the registry is append-only; ` +
        'delete nothing, inspect the existing entry'
    );
  }
  registry.entries.push(entry);
  writeRegistry(registry, path);
  return registry;
}

function writeRegistry(registry: DepositRegistry, path: string): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(registry, null, 2)}\n`);
  renameSync(temporary, path);
}
