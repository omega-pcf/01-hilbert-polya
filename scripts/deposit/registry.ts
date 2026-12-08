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
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';

export const REGISTRY_PATH = 'deposits.json';

export const FIGSHARE_TARGET = 'figshare' as const;

export interface DepositFileRecord {
  name: string;
  id: number;
  md5: string;
}

export interface DepositEntry {
  target: typeof FIGSHARE_TARGET;
  version: string;
  depositId: number;
  doi?: string;
  url?: string;
  timestamp: string;
  files?: DepositFileRecord[];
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

export function emptyRegistry(): DepositRegistry {
  return { description: DESCRIPTION, entries: [] };
}

function isEntry(value: unknown): value is DepositEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<DepositEntry>;
  return (
    entry.target === FIGSHARE_TARGET &&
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
