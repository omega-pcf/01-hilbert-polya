import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'fs';
import { stringify as stringifyYaml } from 'yaml';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
// @ts-ignore
import { Cite, plugins } from '@citation-js/core';
import '@citation-js/plugin-csl';
import '@citation-js/plugin-cff';
import '@citation-js/plugin-bibtex';
import '@citation-js/plugin-zenodo';
import { CslSchemaValidator, formatFinding } from './csl-validate.js';
import { cleanBuildIntermediates } from './cleanup.js';
import type { CslItem } from '@citestyle/types';
import type {
  CitationFileFormat,
  License,
  PackageMetadata,
  ZenodoDepositionMetadata
} from '../types.js';

/** 
 * Configuration Constants 
 */
const PATHS = {
  CSL: 'citation.csl.json',
  CFF: 'CITATION.cff',
  ZENODO: '.zenodo.json',
  BIB: 'src/bibliography.bib',
  CFF_SCHEMA: 'scripts/schemas/cff-schema.json',
  ZENODO_SCHEMA: 'scripts/schemas/zenodo-schema.json',
  CSL_SCHEMA: 'scripts/schemas/csl-data.json',
  PACKAGE_METADATA_SCHEMA: 'scripts/schemas/package-metadata.schema.json',
  BUILD: 'build'
};

/**
 * Release dates are read from the calendar in the project's fixed zone.
 *
 * `toISOString()` is UTC by definition, so a sync started after 18:00 CST
 * (-06:00) wrote the *next* day into CITATION.cff and .zenodo.json — the same
 * rollover scripts/tasks/compile.ts guards against for `\today`.  The zone is
 * pinned to POSIX `CST6`, not `America/Mexico_City`: a build image with no
 * /usr/share/zoneinfo silently falls back to UTC for a named zone, and the
 * host's own zone must not be able to move the emitted date either.  This is
 * the in-process equivalent of the `-e TZ=CST6` compile.ts passes to latexmk.
 */
process.env.TZ = 'CST6';

/** Today's calendar date as YYYY-MM-DD in the pinned zone (never UTC). */
function todayInProjectZone(): string {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * CITATION.cff root constants (SPEC-006 §4.3).
 *
 * `type` stays `software`: the CFF 1.2 root enum admits only `software` and
 * `dataset` (vendored cff-schema.json), so `type: preprint` is not expressable
 * — the work's preprint identity travels in .zenodo.json via
 * `metadata.resourceType` instead (SPEC-006 §10.1 records the schema-forced
 * divergence).  `message` and `cff-version` are format boilerplate no repo of
 * the family customizes.
 */
const CFF_VERSION = '1.2.0';
const CFF_MESSAGE = 'If you use this software, please cite it using these metadata.';
const CFF_TYPE = 'software' as const;

/**
 * Canonical `metadata.resourceType` → Zenodo's vocabulary (SPEC-006 §10.1).
 *
 * The map lives with the Zenodo adapter because the target vocabulary is
 * Zenodo's, not the raw file's.  Extending `resourceType` is a deliberate
 * two-file edit — schema enum plus this map — never an accident: the family
 * flip-flopped the Zenodo type in three same-day commits on 2026-07-28/29
 * (`upload_type: software` → invalid `publication_type` → `publication/preprint`)
 * because the pairing lived unvalidated in code.
 */
const ZENODO_RESOURCE_TYPES: Record<
  PackageMetadata['resourceType'],
  {
    upload_type: ZenodoDepositionMetadata['upload_type'];
    publication_type?: ZenodoDepositionMetadata['publication_type'];
  }
> = {
  preprint: { upload_type: 'publication', publication_type: 'preprint' }
};

/** package.json as the build reads it — the raw home of work identity (SPEC-006 §4.1). */
interface PackageJson {
  description: string;
  keywords: [string, ...string[]];
  license: License;
  repository: { url: string };
  metadata: PackageMetadata;
}

/**
 * The in-memory release record (SPEC-006 §4.4): assembled ONLY from the two
 * raw files (`package.json` + `citation.csl.json`), never from another derived
 * artifact.  Every derived artifact — CITATION.cff, .zenodo.json,
 * src/bibliography.bib — and every future deposit payload renders from this
 * object; no adapter reads another adapter's output.
 */
export interface ReleaseMetadata {
  version: string;
  dateReleased: string;
  title: string;
  abstract: string;
  keywords: [string, ...string[]];
  doi?: string;
  license: License;
  repositoryCode: string;
  authors: PackageMetadata['authors'];
  identifiers?: PackageMetadata['identifiers'];
  language: string;
  resourceType: PackageMetadata['resourceType'];
  accessRight: PackageMetadata['accessRight'];
  zenodoDescription?: string;
  references: NonNullable<CitationFileFormat['references']>;
  csl: CslItem[];
}

/**
 * Validation Engine
 */
class ValidationEngine {
  private ajv = new Ajv({ allErrors: true, strict: false });
  private validators: Map<string, ValidateFunction> = new Map();

  private csl = new CslSchemaValidator(PATHS.CSL_SCHEMA);

  constructor() {
    (addFormats as any)(this.ajv);
  }

  /**
   * Validates the CSL input against the vendored v1.0.2 schema.
   *
   * `enum` / `additionalProperties` failures throw (a foreign type or field
   * is the defect this gate exists for); the rest are reported as warnings
   * because citation-js will still consume the item.
   */
  public validateCsl(data: unknown): void {
    const report = this.csl.check(data);
    for (const warning of report.warnings) {
      console.warn(`  ! citation.csl.json ${formatFinding(warning)}`);
    }
    if (report.errors.length > 0) {
      const details = report.errors.map(formatFinding).join('\n    ');
      throw new Error(`[citation.csl.json] CSL schema validation failed:\n    ${details}`);
    }
    console.log(`  ✓ citation.csl.json validated (${report.items} items).`);
  }

  public validate(data: unknown, schemaPath: string, label: string): void {
    if (!existsSync(schemaPath)) return;
    
    let validateFn = this.validators.get(schemaPath);
    if (!validateFn) {
      const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
      validateFn = this.ajv.compile(schema);
      if (validateFn) {
        this.validators.set(schemaPath, validateFn);
      }
    }

    if (!validateFn) {
      throw new Error(`Failed to compile schema: ${schemaPath}`);
    }

    if (!validateFn(data)) {
      const errors = this.ajv.errorsText(validateFn.errors, { separator: '\n    ' });
      throw new Error(`[${label}] Schema validation failed:\n    ${errors}`);
    }
    console.log(`  ✓ ${label} validated.`);
  }
}

/**
 * Metadata Orchestration leveraging citation-js
 */
export class MetadataPipeline {
  private validator = new ValidationEngine();

  public sync(version: string): void {
    // 1. Assemble the IR once from the two raw files (SPEC-006 §4.4). The
    //    raw-data gate and the CSL validation run inside `assemble`, BEFORE
    //    anything is deleted or written, so a malformed raw file fails under
    //    its own label (SPEC-006 §8.1) instead of surfacing later as a CFF or
    //    Zenodo error with the tree already purged.
    const ir = this.assemble(version);

    this.cleanup();
    console.log(`  Initiating standards-compliant metadata sync v${version}...`);

    // 2. Bibliography (handled by citation-js)
    this.syncBibtex(ir.csl);

    // 3. Derived artifacts — each a pure render of the IR.
    this.writeCff(ir);
    this.writeZenodo(ir);
  }

  /**
   * Assemble the IR from the two raw files, writing nothing.
   *
   * This is the seam SPEC-006 §7 needs: the deposit module renders its
   * payloads from the same object `sync` renders CITATION.cff and
   * .zenodo.json from, so no adapter ever reads another adapter's output
   * (§4.4) and CI can deposit from a checkout with no LaTeX toolchain.
   */
  public assemble(version: string): ReleaseMetadata {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJson;
    this.validator.validate(pkg.metadata, PATHS.PACKAGE_METADATA_SCHEMA, 'package.json.metadata');
    const cslData = this.sanitizeCsl(this.loadCsl());
    return this.buildReleaseMetadata(pkg, cslData, version);
  }

  private cleanup(): void {
    console.log('  Purging rebuildable artifacts...');
    // The generated bibliography and Zenodo metadata are rebuilt from
    // citation.csl.json, so they are deleted whole.  CITATION.cff has been
    // fully derived since SPEC-006 D-4 as well, but it is overwritten in
    // place by writeCff — deleting it first would only widen the window in
    // which a failed sync leaves the tree without it.
    [PATHS.BIB, PATHS.ZENODO].forEach(path => {
      if (existsSync(path)) {
        rmSync(path, { recursive: true, force: true });
        console.log(`    - Deleted ${path}`);
      }
    });
    // `build/` loses its intermediates only: one of the versioned PDFs is a
    // TRACKED artifact, and wiping the whole directory before the render is
    // what used to leave the committed document missing after a failed build.
    cleanBuildIntermediates(PATHS.BUILD);
  }

  private loadCsl(): CslItem[] {
    if (!existsSync(PATHS.CSL)) throw new Error(`Missing source: ${PATHS.CSL}`);
    const items: CslItem[] = JSON.parse(readFileSync(PATHS.CSL, 'utf8'));
    this.validator.validateCsl(items);
    return items;
  }

  private sanitizeCsl(items: CslItem[]): CslItem[] {
    const supMap: Record<string, string> = {
      '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
      '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9'
    };
    
    const sanitize = (str: any): any => {
      if (typeof str !== 'string') return str;
      return str.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (match) => {
        const digits = match.split('').map(char => supMap[char] || char).join('');
        return `<sup>${digits}</sup>`;
      });
    };
    
    return items.map(item => {
      if (item.title) item.title = sanitize(item.title);
      if (item.note) item.note = sanitize(item.note);
      if (item.abstract) item.abstract = sanitize(item.abstract);
      return item;
    });
  }

  private syncBibtex(items: CslItem[]): void {
    // Generate BibLaTeX from CSL (not BibTeX, since we use biber backend).
    // BibLaTeX format produces native biblatex fields (journaltitle, date,
    // location) and entry types (@online, @report), and avoids the
    // howpublished=url duplication that the bibtex format introduces.
    const data = new Cite(items);
    let bib = data.format('biblatex');

    // Extract generated keys in order, then rewrite each one to its CSL id
    // BY POSITION. A global string replace collapses every occurrence onto
    // the first id when citation-js emits the same auto key twice (two works
    // by the same author in the same year opening with the same word), which
    // silently drops one reference from the .bib. Rewriting backwards from
    // the last match keeps the offsets of the earlier matches valid.
    const matches = [...bib.matchAll(/@\w+\{([^,]+)/g)];
    const last = Math.min(items.length, matches.length) - 1;
    for (let i = last; i >= 0; i--) {
      const m = matches[i];
      const autoKey = m[1];
      const cslId = items[i].id;
      if (autoKey && cslId && autoKey !== cslId && m.index !== undefined) {
        const start = m.index + m[0].length - autoKey.length;
        bib = bib.slice(0, start) + cslId + bib.slice(start + autoKey.length);
      }
    }

    writeFileSync(PATHS.BIB, bib);
    console.log(`  ✓ ${PATHS.BIB} generated.`);
  }

  /**
   * Assemble the release IR from the two raw files only (SPEC-006 §4.4).
   *
   * Reads `package.json` (identity) and the sanitized CSL items
   * (references), runs citation-js once to shape the references into CFF
   * form, and returns the single object every derived artifact renders
   * from.  Nothing here reads CITATION.cff, .zenodo.json or any other
   * generated file — the read-modify-write cycle this replaces is gone.
   */
  private buildReleaseMetadata(pkg: PackageJson, items: CslItem[], version: string): ReleaseMetadata {
    // Map CSL items to CFF references using citation-js
    const data = new Cite(items);
    const cffRefData = data.format('cff', { type: 'object' }) as any;
    
    // Bug fix: citation-js treats the first CSL item as the CFF root,
    // discarding it from references. Detect and re-add it.
    const firstItem = items[0];
    const existingRefs = cffRefData.references || [];
    const firstRefId = firstItem?.id;
    const firstAlreadyPresent = existingRefs.some((r: any) => r.name === firstRefId);
    if (firstItem && !firstAlreadyPresent) {
      // Convert first CSL item to CFF reference format
      const authors = (firstItem.author || []).map((a: any) => {
        if (a.literal) return { name: a.literal };
        return { 'family-names': a.family, 'given-names': a.given };
      });
      const firstRef: any = {
        type: 'article',
        title: firstItem.title,
        authors,
        year: firstItem.issued?.['date-parts']?.[0]?.[0],
      };
      if (firstItem['container-title']) firstRef.journal = firstItem['container-title'];
      if (firstItem.volume) firstRef.volume = String(firstItem.volume);
      if (firstItem.issue) firstRef.issue = String(firstItem.issue);
      if (firstItem.page) firstRef.pages = firstItem.page;
      if (firstItem.DOI) firstRef.doi = firstItem.DOI;
      if (firstItem.URL) firstRef.url = firstItem.URL;
      existingRefs.unshift(firstRef);
    }
    
    // Normalize citation-js output to strict CFF 1.2.0
    const references = (cffRefData.references || []).map((ref: any) => {
      // 1. Fix date format (YYYY-MM-DD)
      const fixDate = (val: any) => {
        if (!val) return undefined;
        try {
          const d = new Date(val);
          return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : undefined;
        } catch { return undefined; }
      };
      if (ref['date-published']) ref['date-published'] = fixDate(ref['date-published']);
      if (ref['date-released']) ref['date-released'] = fixDate(ref['date-released']);
      if (ref['date-accessed']) ref['date-accessed'] = fixDate(ref['date-accessed']);

      // 2. Clean DOI formatting
      const cleanDoi = (val: string) => {
        if (!val) return val;
        return val.replace(/^https?:\/\/doi\.org\//, '').replace(/^doi:/, '').trim();
      };
      if (ref.doi) ref.doi = cleanDoi(ref.doi);

      // 3. Validate ISSN formatting
      if (ref.issn) {
        const firstIssn = ref.issn.split(/[,;]/)[0].trim();
        if (/^\d{4}-\d{3}[\dxX]$/.test(firstIssn)) ref.issn = firstIssn;
        else delete ref.issn;
      }

      // 4. Sanitize identifiers
      if (ref.identifiers) {
        ref.identifiers = ref.identifiers.filter((id: any) => {
          if (id.type === 'doi') id.value = cleanDoi(id.value);
          return ['doi', 'url', 'swh', 'isbn', 'issn', 'other'].includes(id.type);
        });
      }
      
      // 5. Normalize publisher metadata (ensure 2-letter ISO country codes)
      if (ref.publisher && ref.publisher.country && !/^[A-Z]{2}$/.test(ref.publisher.country)) {
        delete ref.publisher.country;
      }
      
      // 5b. Normalize institution metadata (same ISO country check)
      if (ref.institution && ref.institution.country && !/^[A-Z]{2}$/.test(ref.institution.country)) {
        delete ref.institution.country;
      }
      
      // 6. Normalize language codes (ensure 2-3 letter ISO codes)
      if (ref.languages) {
        ref.languages = ref.languages.filter((l: string) => /^[a-z]{2,3}$/.test(l));
        if (ref.languages.length === 0) delete ref.languages;
      }

      // 7. Deduplicate authors
      if (ref.authors) {
        const uniqueAuthors = new Map();
        ref.authors.forEach((a: any) => {
          const key = JSON.stringify(a);
          if (!uniqueAuthors.has(key)) uniqueAuthors.set(key, a);
        });
        ref.authors = Array.from(uniqueAuthors.values());
      }
      
      delete ref.month;
      return ref;
    });

    return {
      version,
      dateReleased: todayInProjectZone(),
      title: pkg.description,
      abstract: pkg.metadata.abstract,
      keywords: pkg.keywords,
      doi: pkg.metadata.doi,
      license: pkg.license,
      repositoryCode: pkg.repository.url.replace(/\.git$/, '').replace(/\/$/, ''),
      authors: pkg.metadata.authors,
      identifiers: pkg.metadata.identifiers,
      language: pkg.metadata.language,
      resourceType: pkg.metadata.resourceType,
      accessRight: pkg.metadata.accessRight,
      zenodoDescription: pkg.metadata.zenodo_description,
      references,
      csl: items
    };
  }

  /**
   * Render the IR into CITATION.cff (SPEC-006 §4.3 — fully derived).
   *
   * Key order matches the historical hand-authored file so a regeneration is
   * byte-stable modulo the date fields.  Written only by this method: never
   * read back as an input, never hand-edited (cleanup.ts has classified it
   * as a generated release file since before SPEC-006).
   */
  private writeCff(ir: ReleaseMetadata): CitationFileFormat {
    const cff: CitationFileFormat = {
      'cff-version': CFF_VERSION,
      message: CFF_MESSAGE,
      title: ir.title,
      type: CFF_TYPE,
      version: ir.version,
      'date-released': ir.dateReleased,
      authors: ir.authors,
      'repository-code': ir.repositoryCode,
      license: ir.license,
      keywords: ir.keywords,
      ...(ir.identifiers ? { identifiers: ir.identifiers } : {}),
      abstract: ir.abstract,
      references: ir.references,
      ...(ir.doi ? { doi: ir.doi } : {})
    };

    writeFileSync(PATHS.CFF, stringifyYaml(cff));
    this.validator.validate(cff, PATHS.CFF_SCHEMA, 'CITATION.cff');
    console.log(`  ✓ ${PATHS.CFF} generated from package.json + citation.csl.json.`);
    return cff;
  }

  /**
   * Render the IR into .zenodo.json — the committed input the official
   * webhook reads (SPEC-006 D-2: the Zenodo channel stays as it is).
   *
   * The resource-type pairing (upload_type/publication_type) comes from
   * ZENODO_RESOURCE_TYPES — never typed inline — so an unmapped canonical
   * value fails the build instead of the deposit.
   */
  private writeZenodo(ir: ReleaseMetadata): void {
    const zenodoType = ZENODO_RESOURCE_TYPES[ir.resourceType];

    // Generate references from the IR's sanitized CFF-form references to
    // avoid re-parsing slop
    const references = (ir.references || [])
      .map((ref: any) => {
        const authors = (ref.authors || [])
          .map((a: any) => `${a['family-names'] || a.name}${a['given-names'] ? ', ' + a['given-names'] : ''}`)
          .join('; ');
        
        const year = ref.year || ref['date-published']?.split('-')[0] || '';
        let refStr = `${authors} (${year}). ${ref.title}.`;
        
        // Add container info (journal, volume, issue, pages)
        let container = '';
        if (ref.journal) container += ` ${ref.journal}.`;
        else if (ref['conference-name']) container += ` ${ref['conference-name']}.`;
        else if (ref.publisher?.name) container += ` ${ref.publisher.name}.`;
        
        if (ref.volume) container += ` ${ref.volume}`;
        if (ref.issue) container += `(${ref.issue})`;
        
        const pages = ref.pages || (ref.start && ref.end ? `${ref.start}–${ref.end}` : ref.start || '');
        if (pages) container += `, ${pages}.`; else if (ref.volume || ref.issue) container += '.';

        refStr += container;

        // Add DOI (primary link)
        if (ref.doi) {
          const doiUrl = `https://doi.org/${ref.doi.replace(/^doi:/, '')}`;
          refStr += ` ${doiUrl}`;
        }

        // Add URL (only if not a duplicate of the DOI link)
        if (ref.url) {
          const cleanUrl = ref.url.replace(/^doi:/, '');
          const isDoiLink = cleanUrl.includes('doi.org/');
          if (!isDoiLink || !ref.doi) {
            if (!refStr.includes(cleanUrl)) {
              refStr += ` ${cleanUrl}`;
            }
          }
        }

        return refStr.replace(/\.\./g, '.').trim();
      })
      .sort((a, b) => a.localeCompare(b));

    const zenodo: ZenodoDepositionMetadata = {
      title: ir.title,
      description: ir.zenodoDescription || ir.abstract || ir.title,
      version: ir.version,
      publication_date: ir.dateReleased,
      creators: (ir.authors || []).map((a: any) => ({
        name: a.name || `${a['family-names']}, ${a['given-names'] || ''}`.trim().replace(/,$/, ''),
        affiliation: a.affiliation,
        orcid: a.orcid?.replace(/.*orcid.org\//, '')
      })),
      keywords: ir.keywords || [],
      upload_type: zenodoType.upload_type,
      ...(zenodoType.publication_type ? { publication_type: zenodoType.publication_type } : {}),
      access_right: ir.accessRight,
      license: Array.isArray(ir.license) ? (ir.license as any)[0] : (ir.license as string || 'cc-by-4.0'),
      language: ir.language,
      ...(ir.doi ? { doi: ir.doi } : {}),
      references: references
    };

    if (ir.repositoryCode) {
      zenodo.related_identifiers = [
        {
          identifier: ir.repositoryCode,
          relation: 'isSupplementTo',
          resource_type: 'software'
        }
      ];
    }

    // Add references with DOIs as related identifiers
    (ir.references || []).forEach((ref: any) => {
      if (ref.doi) {
        if (!zenodo.related_identifiers) zenodo.related_identifiers = [];
        
        // Map CFF resource types to Zenodo resource types
        let resourceType = 'publication';
        const type = ref.type?.toLowerCase();
        const typeMap: Record<string, string> = {
          'software': 'software',
          'dataset': 'dataset',
          'image': 'image',
          'video': 'video',
          'article': 'publication-article',
          'book': 'publication-book',
          'book-section': 'publication-section',
          'proceedings-article': 'publication-conferencepaper',
          'conference-paper': 'publication-conferencepaper',
          'report': 'publication',
          'thesis': 'publication-thesis',
          'manuscript': 'publication-preprint',
          'preprint': 'publication-preprint',
        };
        resourceType = typeMap[type] || 'publication';
        
        zenodo.related_identifiers.push({
          identifier: ref.doi,
          relation: 'cites',
          resource_type: resourceType as any
        });
      }
    });

    writeFileSync(PATHS.ZENODO, JSON.stringify(zenodo, null, 2) + '\n');
    this.validator.validate(zenodo, PATHS.ZENODO_SCHEMA, '.zenodo.json');
    console.log(`  ✓ ${PATHS.ZENODO} generated from the release metadata.`);
  }
}

/**
 * Entry Point
 */

/**
 * Assemble the release IR from the two raw files without writing anything
 * (SPEC-006 §4.4, §7). `pnpm run deposit` and the GitHub Action render every
 * mirror payload from this object, so a deposit needs no LaTeX toolchain and
 * never reads a derived artifact such as CITATION.cff or .zenodo.json.
 */
export function assembleReleaseMetadata(version: string): ReleaseMetadata {
  return new MetadataPipeline().assemble(version);
}

export function syncCitationMetadata(version: string): void {
  try {
    const pipeline = new MetadataPipeline();
    pipeline.sync(version);
  } catch (error) {
    console.error(`  [Fatal] Sync failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
