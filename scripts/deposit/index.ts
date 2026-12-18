#!/usr/bin/env tsx
/**
 * `pnpm run deposit` — the local entry point of SPEC-006 §7.
 *
 * The GitHub Action (`.github/workflows/deposit.yml`) runs this same module on
 * `release: published`; running it by hand replays the deposit, so CI and a
 * laptop can never drift apart (§9: "local replay reproduces it").
 *
 * One entry point, every target of §6:
 *
 *   --target figshare              the Phase-2 mirror (default)
 *   --target dataverse             every instance enabled in package.json
 *                                  metadata.deposits.dataverse (SPEC-006 §10.6)
 *   --target dataverse:HARVARD     one enabled Dataverse instance
 *   --target all                   figshare + every enabled Dataverse instance
 *
 * Sequence, with the §8.4 boundary marked:
 *
 *   [offline]  IR from the two raw files → render payload → schema-validate
 *   [offline]  resolve the release asset set (every artifact PDF of the
 *              resolved list + `checksums.txt`, multi-artifact build spec §6)
 *   [offline]  `--dry-run` stops here: print the PLAN per instance (create vs.
 *              new version — no state read, no write), touch nothing
 *   [network]  idempotency guard → instance schema/license lookup →
 *              create (no pid) | read the pid's version state → upload → publish
 *   [state]    append to `deposits.json` (never pushed by CI — artifact only)
 *
 * Secrets: `FIGSHARE_TOKEN` and one `DATAVERSE_<ID>_TOKEN` per instance, from
 * the environment (GitHub Secrets in CI) or from the local `.env`, which is
 * gitignored. A target whose token is absent or empty is SKIPPED with a
 * warning — one unconfigured instance must not take down the deposit of the
 * others — and no token is ever printed, not in logs, not in errors.
 */
import { existsSync, readFileSync } from 'fs';
import { assembleReleaseMetadata, type ReleaseMetadata } from '../tasks/citation.js';
import { artifactOutputPdf, resolveArtifacts, type PackageJsonLike } from '../utils/artifacts.js';
import {
  TARGETS_PATH,
  buildDatasetPayload,
  depositToDataverse,
  loadDataverseTargets,
  loadEnabledInstances,
  planForInstance,
  readReleaseAsset,
  resolveDataverseToken,
  runDataverseDeposits,
  validateDatasetPayload,
  type DataverseInstance
} from './dataverse.js';
import { buildArticlePayload, depositToFigshare, FIGSHARE_API_BASE, mirrorMarker, readUploadFile, validateArticlePayload } from './figshare.js';
import { REGISTRY_PATH, appendEntry, findEntry, readRegistry } from './registry.js';
import { fetchTransport } from './transport.js';

interface CliOptions {
  dryRun: boolean;
  target: string;
}

/** What one pass of the CLI deposits: the Figshare mirror, Dataverse instances, or both. */
interface TargetPlan {
  figshare: boolean;
  dataverse: DataverseInstance[];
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
      if (!value) throw new Error('--target needs a value (figshare | dataverse | dataverse:<ID> | all)');
      options.target = value;
    } else if (arg.startsWith('--target=')) {
      options.target = arg.slice('--target='.length);
    } else {
      throw new Error(`unknown argument: ${arg} (supported: --dry-run, --target figshare|dataverse|dataverse:<ID>|all)`);
    }
  }
  return options;
}

/**
 * Turn `--target` into the plan to execute. An unknown Dataverse id fails
 * here, offline, naming the ids the catalog actually carries — a typo must
 * not become a silent no-op — and a known-but-not-enabled id fails with the
 * package.json field that enables it: the catalog (`targets.json`) says which
 * instances EXIST, `metadata.deposits.dataverse` says which this repository
 * DEPOSITS TO (SPEC-006 §10.6).
 */
function planTargets(spec: string): TargetPlan {
  const catalog = loadDataverseTargets();
  const enabled = loadEnabledInstances();
  if (spec === 'figshare') return { figshare: true, dataverse: [] };
  if (spec === 'all') return { figshare: true, dataverse: enabled };
  if (spec === 'dataverse') {
    if (enabled.length === 0) {
      console.log(
        'no Dataverse instance is enabled — package.json metadata.deposits.dataverse is empty; ' +
          'nothing to deposit.'
      );
    }
    return { figshare: false, dataverse: enabled };
  }

  const prefix = 'dataverse:';
  if (spec.startsWith(prefix)) {
    const id = spec.slice(prefix.length);
    if (!catalog.some(instance => instance.id === id)) {
      throw new Error(
        `unknown Dataverse target "${id}" — ${TARGET_HINT}${catalog.map(instance => instance.id).join(', ')}`
      );
    }
    const instance = enabled.find(candidate => candidate.id === id);
    if (!instance) {
      throw new Error(
        `Dataverse target "${id}" is in ${TARGETS_PATH} but not enabled — add ` +
          `metadata.deposits.dataverse.${id} (with its parent) to package.json first`
      );
    }
    return { figshare: false, dataverse: [instance] };
  }

  throw new Error(
    `unknown target "${spec}" — supported: figshare, dataverse, dataverse:<ID>, all ` +
      `(${TARGET_HINT}${catalog.map(instance => instance.id).join(', ')})`
  );
}

const TARGET_HINT = 'Dataverse ids in the catalog: ';

/**
 * Load the gitignored local `.env` without overriding the environment —
 * the CI job injects `FIGSHARE_TOKEN` and `DATAVERSE_<ID>_TOKEN` directly, and
 * dotenv's precedence is exactly this: process environment wins, the file only
 * fills the gaps.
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

/**
 * The release asset set of `.release-it.ts` `github.assets`, resolved for this
 * version: EVERY artifact PDF of the declaration (not a path literal) plus
 * `checksums.txt` — one upload set, whatever the artifact count (spec §6).
 */
function releaseAssets(version: string): string[] {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJsonLike;
  const config = { buildDir: 'build', version };
  const pdfs = resolveArtifacts(pkg).map((artifact) => artifactOutputPdf(config, artifact));
  return [...pdfs, 'checksums.txt'];
}

/* --------------------------------------------------------------- figshare */

async function runFigshare(options: {
  dryRun: boolean;
  ir: ReleaseMetadata;
  files: string[];
}): Promise<void> {
  const { ir } = options;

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
    const assets = options.files.map(readUploadFile);
    console.log('dry run — payload validated, no network call made, nothing recorded.');
    console.log(`  target:   figshare`);
    console.log(`  marker:   ${mirrorMarker(ir.version)}`);
    console.log(`  assets:   ${assets.map(asset => `${asset.name} (${asset.size} bytes, md5 ${asset.md5})`).join(', ')}`);
    console.log(`  payload:  ${JSON.stringify(payload, null, 2)}`);
    return;
  }

  const token = process.env.FIGSHARE_TOKEN;
  if (!token) {
    // A target without a token is skipped, not fatal (SPEC-006 §7): the other
    // targets of this run still deposit.
    console.warn('  ! figshare skipped — FIGSHARE_TOKEN is not set (GitHub Secrets or the gitignored .env).');
    return;
  }

  console.log(`Depositing to Figshare (${FIGSHARE_API_BASE}) from the release metadata...`);
  const outcome = await depositToFigshare({
    ir,
    token,
    transport: fetchTransport(),
    files: options.files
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

/* -------------------------------------------------------------- dataverse */

async function runDataverseDryRun(
  instances: DataverseInstance[],
  ir: ReleaseMetadata,
  files: string[],
  contactEmail: string,
  dataverseSubject: string | undefined
): Promise<void> {
  // The same offline gates as the real run: render → validate → resolve the
  // whole asset set. An instance that cannot render (no contactEmail, no
  // subject) fails here, before any network call, exactly as it would on a
  // real deposit. NO state is read either: the plan is derived from the
  // CONFIGURATION alone — a pid says "new version", its absence says
  // "create" — and the version state of a pid is checked at run time (§7).
  const assets = files.map(readReleaseAsset);
  console.log('dry run — payload validated, no network call made, nothing recorded.');
  for (const instance of instances) {
    const payload = validateDatasetPayload(
      buildDatasetPayload(ir, instance, contactEmail, dataverseSubject)
    );
    console.log(`  target:   dataverse:${instance.id} (${instance.baseUrl})`);
    console.log(`  plan:     ${planForInstance(instance)}`);
    console.log(`  marker:   ${mirrorMarker(ir.version)}`);
    console.log(`  assets:   ${assets.map(asset => `${asset.name} (${asset.size} bytes)`).join(', ')}`);
    console.log(`  payload:  ${JSON.stringify(payload, null, 2)}`);
  }
}

async function runDataverseLive(
  instances: DataverseInstance[],
  ir: ReleaseMetadata,
  files: string[],
  contactEmail: string,
  dataverseSubject: string | undefined
): Promise<string[]> {
  const result = await runDataverseDeposits({
    ir,
    instances,
    dataverseSubject,
    env: process.env,
    transport: fetchTransport(),
    files,
    contactEmail
  });
  return result.failures.map(failure => `${failure.target}: ${failure.error.message}`);
}

/* -------------------------------------------------------------------- cli */

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const plan = planTargets(options.target);

  // The IR is assembled from the two raw files only: no adapter reads another
  // adapter's output (§4.4), and no LaTeX toolchain is needed (§7).
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
    version: string;
    metadata: { contactEmail: string; dataverseSubject?: string };
  };
  const contactEmail = pkg.metadata.contactEmail;
  const dataverseSubject = pkg.metadata.dataverseSubject;
  const ir = assembleReleaseMetadata(pkg.version);
  const files = releaseAssets(ir.version);

  const failures: string[] = [];

  if (plan.figshare) {
    try {
      await runFigshare({ dryRun: options.dryRun, ir, files });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[deposit] figshare: ${message}`);
      failures.push(`figshare: ${message}`);
    }
  }

  if (plan.dataverse.length > 0) {
    try {
      if (options.dryRun) {
        await runDataverseDryRun(plan.dataverse, ir, files, contactEmail, dataverseSubject);
      } else {
        failures.push(
          ...(await runDataverseLive(plan.dataverse, ir, files, contactEmail, dataverseSubject))
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[deposit] dataverse: ${message}`);
      failures.push(`dataverse: ${message}`);
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `deposit failed for ${failures.length} target(s):\n  - ${failures.join('\n  - ')}\n` +
        'every other target of this run was still attempted; nothing else was recorded'
    );
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadLocalEnv('.env');
  main().catch((error: unknown) => {
    // Never echo the environment: an error object may carry request context.
    console.error(`[deposit] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
