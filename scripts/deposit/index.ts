#!/usr/bin/env tsx
/**
 * `pnpm run deposit` — the local entry point of SPEC-006 §7.
 *
 * The GitHub Action (`.github/workflows/figshare-deposit.yml`) runs this same
 * module on `release: published`; running it by hand replays the deposit, so
 * CI and a laptop can never drift apart (§9: "local replay reproduces it").
 *
 * Sequence, with the §8.4 boundary marked:
 *
 *   [offline]  IR from the two raw files → render payload → schema-validate
 *   [offline]  resolve the release asset set (`build/document-v*.pdf` + `checksums.txt`)
 *   [offline]  `--dry-run` stops here: print, touch nothing
 *   [network]  idempotency guard → license lookup → create → upload → publish
 *   [state]    append to `deposits.json` (never pushed by CI — artifact only)
 *
 * Secrets: `FIGSHARE_TOKEN` from the environment (GitHub Secrets in CI) or
 * from the local `.env`, which is gitignored. The token is never printed —
 * not in logs, not in errors.
 */
import { existsSync, readFileSync } from 'fs';
import { assembleReleaseMetadata } from '../tasks/citation.js';
import { buildArticlePayload, depositToFigshare, FIGSHARE_API_BASE, mirrorMarker, readUploadFile, validateArticlePayload } from './figshare.js';
import { REGISTRY_PATH, appendEntry, findEntry, readRegistry } from './registry.js';
import { fetchTransport } from './transport.js';

interface CliOptions {
  dryRun: boolean;
  target: string;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { dryRun: false, target: 'figshare' };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--') {
      // pnpm forwards the separator itself; the entry point only cares about
      // the flags behind it (`pnpm run deposit -- --dry-run`).
      continue;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--target') {
      const value = argv[++index];
      if (!value) throw new Error('--target needs a value (figshare)');
      options.target = value;
    } else if (arg.startsWith('--target=')) {
      options.target = arg.slice('--target='.length);
    } else {
      throw new Error(`unknown argument: ${arg} (supported: --dry-run, --target figshare)`);
    }
  }
  return options;
}

/**
 * Load the gitignored local `.env` without overriding the environment —
 * the CI job injects `FIGSHARE_TOKEN` directly, and dotenv's precedence is
 * exactly this: process environment wins, the file only fills the gaps.
 *
 * The parser is deliberately dependency-free (12 lines) so `pnpm run deposit`
 * is one command in both runners; values are never logged.
 */
function loadLocalEnv(path: string): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (process.env[key] !== undefined) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

/** The release asset set of `.release-it.ts` `github.assets`, resolved for this version. */
function releaseAssets(version: string): string[] {
  return [`build/document-v${version}.pdf`, 'checksums.txt'];
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (options.target !== 'figshare') {
    throw new Error(`unknown target "${options.target}" — Phase 2 ships figshare only (SPEC-006 §6)`);
  }

  // The IR is assembled from the two raw files only: no adapter reads another
  // adapter's output (§4.4), and no LaTeX toolchain is needed (§7).
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const ir = assembleReleaseMetadata(pkg.version);
  const files = releaseAssets(ir.version);

  const registry = readRegistry(REGISTRY_PATH);
  const recorded = findEntry(registry, 'figshare', ir.version);
  if (recorded) {
    console.log(
      `deposits.json already records figshare ${ir.version} (id ${recorded.depositId}` +
        `${recorded.doi ? `, doi ${recorded.doi}` : ''}) — nothing to do.`
    );
    return;
  }

  if (options.dryRun) {
    const payload = validateArticlePayload(buildArticlePayload(ir));
    // Resolve the asset set offline too: a dry run must fail for the same
    // reason the real run would (§8.4 — the whole set or nothing).
    const assets = files.map(readUploadFile);
    console.log('dry run — payload validated, no network call made, nothing recorded.');
    console.log(`  marker:   ${mirrorMarker(ir.version)}`);
    console.log(`  assets:   ${assets.map(asset => `${asset.name} (${asset.size} bytes, md5 ${asset.md5})`).join(', ')}`);
    console.log(`  payload:  ${JSON.stringify(payload, null, 2)}`);
    return;
  }

  const token = process.env.FIGSHARE_TOKEN;
  if (!token) {
    throw new Error(
      'FIGSHARE_TOKEN is not set — add it to the repository secrets (GitHub Action) or to the ' +
        'gitignored .env (local replay); no token is ever printed or committed'
    );
  }

  console.log(`Depositing to Figshare (${FIGSHARE_API_BASE}) from the release metadata...`);
  const outcome = await depositToFigshare({
    ir,
    token,
    transport: fetchTransport(),
    files
  });

  appendEntry(outcome.entry, REGISTRY_PATH);
  const suffix = outcome.entry.doi ? `, doi ${outcome.entry.doi}` : '';
  if (outcome.skipped) {
    console.log(
      `  = mirror already existed for ${ir.version} (id ${outcome.entry.depositId}${suffix}); ` +
        `recorded in ${REGISTRY_PATH}.`
    );
  } else {
    console.log(
      `  ✓ deposited ${ir.version} as Figshare article ${outcome.entry.depositId}${suffix}; ` +
        `recorded in ${REGISTRY_PATH}.`
    );
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    // Never echo the environment: an error object may carry request context.
    console.error(`[deposit] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
