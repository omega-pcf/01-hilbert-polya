#!/usr/bin/env tsx
/**
 * The artifact declaration resolver — multi-artifact build spec §2/§3/§5.
 *
 * package.json's top-level `artifacts` array is the SINGLE declaration of what
 * this repository renders. No script may name a tex file or a PDF path literal
 * again: everything derives from `resolveArtifacts`, and the legacy
 * single-artifact fields of ReleaseConfig (sourceTex/outputPdf) are gone so no
 * caller can bypass the list.
 *
 * A repository WITHOUT the array resolves to the transition default (spec §5):
 * one artifact, source main.tex, output stem `document` — every path, filename,
 * checksum line and gate output byte-identical to the pre-multi-artifact build.
 * That default is what makes the family propagation behavior-preserving; it
 * exists solely so no repository is forced into a coordinated edit.
 *
 * The mechanism constants stay in code (two-round rule, output directory,
 * log-gate patterns); package.json carries only what differs per repository.
 */
import { existsSync, readFileSync } from 'fs';
import type { ArtifactConfig } from '../types.js';

/**
 * The slice of package.json this resolver reads. Structural on purpose: the
 * root package.json has no generated type, and the artifacts contract lives in
 * `scripts/schemas/package-artifacts.schema.json` (types via generate:types).
 */
export interface PackageJsonLike {
  artifacts?: ArtifactConfig[];
  metadata?: { keywordsPrinted?: string };
}

/** The default artifact of a repository that declares no array (spec §5). */
export const TRANSITION_DEFAULT_ID = 'document';
export const TRANSITION_DEFAULT_SOURCE = 'main.tex';
export const TRANSITION_DEFAULT_OUTPUT = 'document';

/**
 * Resolve the ordered artifact list, failing loudly BEFORE the render rather
 * than inside latexmk.
 */
export function resolveArtifacts(pkg: PackageJsonLike): ArtifactConfig[] {
  const declared = pkg.artifacts;
  if (!declared || declared.length === 0) {
    // Transition default (spec §5). `metadata.keywordsPrinted` is optional in
    // the schema since the multi-artifact spec (the value moves into
    // artifacts[].keywordsPrinted); a repository without the array still
    // carries it, and `?? ''` only satisfies the type for a pathological tree.
    return [
      {
        id: TRANSITION_DEFAULT_ID,
        source: TRANSITION_DEFAULT_SOURCE,
        output: TRANSITION_DEFAULT_OUTPUT,
        keywordsPrinted: pkg.metadata?.keywordsPrinted ?? '',
      },
    ];
  }
  assertUniqueIds(declared);
  assertOneMain(declared);
  assertExistingSources(declared);
  assertFigures(declared);
  return declared;
}

/** Exactly one artifact may be `main.tex` — the family's manuscript anchor. */
function assertOneMain(declared: ArtifactConfig[]): void {
  const mains = declared.filter(a => a.source === TRANSITION_DEFAULT_SOURCE);
  if (mains.length !== 1) {
    throw new Error(
      `artifacts must contain exactly one source "${TRANSITION_DEFAULT_SOURCE}" (found ${mains.length}); ` +
        `the manuscript anchor is what the default, parity and selfcitations tasks key on`
    );
  }
}

function assertUniqueIds(declared: ArtifactConfig[]): void {
  const seen = new Set<string>();
  for (const artifact of declared) {
    if (seen.has(artifact.id)) {
      throw new Error(`artifacts ids must be unique: "${artifact.id}" is declared twice`);
    }
    seen.add(artifact.id);
  }
}

function assertExistingSources(declared: ArtifactConfig[]): void {
  for (const artifact of declared) {
    if (!existsSync(artifact.source)) {
      throw new Error(
        `artifacts source "${artifact.source}" (id "${artifact.id}") does not exist in this repository`
      );
    }
  }
}

/** TeX comments are not declarations: strip them before scanning a source. */
function stripTexComments(tex: string): string {
  return tex.replace(/(^|[^\\])%/gm, '$1');
}

/**
 * The `\includegraphics` file names ONE artifact source pulls in, in order.
 * The optional `[...]` argument is scanned brace-aware so a width expression
 * cannot end the match early; a `\graphicspath` name (`fig_x.pdf`) is compared
 * against the declared path (`images/fig_x.pdf`) by suffix in `assertFigures`.
 */
export function includeGraphicsOf(tex: string): string[] {
  const text = stripTexComments(tex);
  const names: string[] = [];
  for (const match of text.matchAll(/\\includegraphics(?![a-zA-Z])/g)) {
    let i = match.index! + match[0].length;
    while (/\s/.test(text.charAt(i))) i += 1;
    if (text.charAt(i) === '[') {
      let depth = 0;
      for (; i < text.length; i += 1) {
        if (text.charAt(i) === '[') depth += 1;
        else if (text.charAt(i) === ']') {
          depth -= 1;
          if (depth === 0) {
            i += 1;
            break;
          }
        }
      }
      while (/\s/.test(text.charAt(i))) i += 1;
    }
    if (text.charAt(i) !== '{') continue;
    const start = i + 1;
    let depth = 0;
    for (; i < text.length; i += 1) {
      if (text.charAt(i) === '{') depth += 1;
      else if (text.charAt(i) === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    names.push(text.slice(start, i));
  }
  return names;
}

/**
 * The figure contract of the DECLARATION (spec §2 field contract, spec §8 T10):
 * every listed file exists, no file is claimed by two artifacts, and every
 * `\includegraphics` of an artifact resolves inside its own list — all three
 * checked HERE, before the render, so a missing plate fails under the
 * declaration's label instead of inside latexmk.
 *
 * Runs only for a repository that DECLARES the array: the transition default
 * carries no figure contract (spec §5 — a repository without the array keeps
 * today's behavior byte for byte, including an `\includegraphics` that no
 * declaration ever mentioned).
 */
function assertFigures(declared: ArtifactConfig[]): void {
  const claimed = new Map<string, string>();
  for (const artifact of declared) {
    const figures = artifact.figures ?? [];
    for (const figure of figures) {
      if (!existsSync(figure)) {
        throw new Error(
          `artifacts figures of "${artifact.id}" lists "${figure}", which does not exist in this repository`
        );
      }
      const owner = claimed.get(figure);
      if (owner !== undefined) {
        throw new Error(
          `figure "${figure}" is claimed by two artifacts ("${owner}" and "${artifact.id}"); ` +
            `a figure belongs to exactly one artifact`
        );
      }
      claimed.set(figure, artifact.id);
    }
    for (const name of includeGraphicsOf(readFileSync(artifact.source, 'utf8'))) {
      const covered = figures.some((figure) => figure === name || figure.endsWith(`/${name}`));
      if (!covered) {
        throw new Error(
          `${artifact.source} includes graphics "${name}" that artifact "${artifact.id}" does not ` +
            `claim in its figures list — declare it there so the artifact's plates are enumerable`
        );
      }
    }
  }
}

/** The primary artifact: the `main.tex` anchor (resolveArtifacts guarantees one). */
export function primaryArtifact(config: { artifacts: ArtifactConfig[] }): ArtifactConfig {
  const primary = config.artifacts.find(a => a.source === TRANSITION_DEFAULT_SOURCE);
  if (!primary) {
    throw new Error(`resolved artifact list has no ${TRANSITION_DEFAULT_SOURCE} anchor`);
  }
  return primary;
}

/** Output PDF path of one artifact: `build/<output>-v<version>.pdf` (spec §2). */
export function artifactOutputPdf(
  config: { buildDir: string; version: string },
  artifact: ArtifactConfig
): string {
  return `${config.buildDir}/${artifact.output}-v${config.version}.pdf`;
}
