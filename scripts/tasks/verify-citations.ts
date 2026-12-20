/**
 * Registry verification of the citation records — the live pass, its stamp,
 * and the offline gate (`--check`) that `validate` runs.
 *
 * WHY THIS EXISTS.  Every DOI and every printed field of `citation.csl.json`
 * is a claim about an external record.  The claim is settled once per wave,
 * against the register that owns the identifier (Crossref for `10.x` DOIs,
 * DataCite for the `10.5281`/`10.48550` deposits), and the RESULT is embedded
 * in the record itself as the note's `Registry check: …` clause — the family
 * practice already carried by the registry prose in the records' notes and by
 * the dated per-row verification reports under `docs/reports/`.  The process
 * document is the omega-pcf skill reference `references/csl-validation.md`
 * § *Registry verification*; this file is its machine half.
 *
 * THE CLAUSE (the evidence format, parsed identically by every mode):
 *
 *     Registry check: <Authority>, <YYYY-MM-DD>; <verdict>.
 *
 *   <Authority>  `Crossref`, `DataCite`, or `Crossref and DataCite` — it must
 *                match the record's own identifier (a `10.5281`/`10.48550`
 *                DOI is a DataCite deposit, any other `10.x` DOI is a
 *                Crossref deposit, a record without a DOI is checked at both
 *                by title), so a clause that names the wrong register is a
 *                gate error.
 *   <YYYY-MM-DD> the date the live pass actually answered (never in the
 *                future).
 *   <verdict>    a CLOSED vocabulary, and each form is tied to the record's
 *                own fields:
 *                  `fields match`                              — requires a DOI
 *                  `discrepancy reported (CIT-NNN)`            — the finding is
 *                        itemized in the named report; the record is NOT
 *                        silently fixed (report, never fix)
 *                  `no DOI record (negative title search)`     — requires that
 *                        the record carry NO DOI
 *
 * MODES
 *   --check       OFFLINE (no network): every record carries exactly one
 *                 well-formed clause, and the clause agrees with the record's
 *                 own fields (DOI presence, authority, closed verdict
 *                 vocabulary, date not in the future).  This is the gate
 *                 wired into `validate` after `csl:check`.  It proves
 *                 CONSISTENCY, not correspondence with the register — that
 *                 correspondence is a claim of the live pass and is re-made
 *                 manually (below), never in a build.
 *   --live        ONLINE: fetch every record's register (polite, one request
 *                 per ~1.1 s, retried once, with a total-runtime budget),
 *                 compare title / authors / year / venue / volume / issue /
 *                 page field by field, print the verdict table, and exit 1
 *                 when any row is a finding.  Read-only: it never writes.
 *   --stamp       `--live` plus: embed the clause of each row into
 *                 `citation.csl.json` (records that already carry a clause
 *                 are left untouched unless `--refresh`; rows with no answer
 *                 are never stamped, so an unanswered register can never
 *                 read as a verification).  The report id of a discrepancy
 *                 clause comes from `--report CIT-NNN`.
 *
 * Freshness (the refresh rule): a record that CHANGES loses trust in its
 * clause — re-run `--live` for that record and `--refresh --stamp`.  The
 * offline gate cannot detect a stale clause against a changed record (it has
 * no register to ask); that blind spot is stated in the process document and
 * the detection lives in the review of any wave that edits a record.
 *
 * Usage: pnpm exec tsx scripts/tasks/verify-citations.ts --check
 *         pnpm exec tsx scripts/tasks/verify-citations.ts --live
 *         pnpm exec tsx scripts/tasks/verify-citations.ts --stamp --report CIT-002
 *         options: --root <dir>   (default `.`, holds citation.csl.json)
 *                  --budget <sec> (live: total runtime cap, default 600)
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';

/** The conventional CSL export of a repository; absence of it is a skip. */
export const DEFAULT_CSL = 'citation.csl.json';

/** Politeness: one request per interval, Crossref/DataCite policy friendly. */
const REQUEST_INTERVAL_MS = 1100;
const FETCH_TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 3_000;
const DEFAULT_BUDGET_S = 600;

interface CslItem {
  id?: string;
  type?: string;
  title?: string;
  author?: { family?: string; given?: string; literal?: string }[];
  issued?: { 'date-parts'?: number[][] };
  'container-title'?: string;
  volume?: string;
  issue?: string;
  page?: string;
  DOI?: string;
  note?: string;
  [key: string]: unknown;
}

/* ------------------------------------------------------------------ *
 * The clause grammar
 * ------------------------------------------------------------------ */

const AUTHORITIES = ['Crossref', 'DataCite'] as const;
type Authority = (typeof AUTHORITIES)[number];

const VERDICT_FIELDS_MATCH = 'fields match';
const VERDICT_NO_DOI = 'no DOI record (negative title search)';
const verdictDiscrepancy = (report: string) => `discrepancy reported (${report})`;

/** One clause, wherever it sits in the note (the preprint-version hook may
 * append its own trailing token after it). */
const CLAUSE_RE =
  /Registry check: (Crossref and DataCite|Crossref|DataCite), (\d{4}-\d{2}-\d{2}); (fields match|discrepancy reported \(CIT-\d+\)|no DOI record \(negative title search\))\./;

function clause(authorities: Authority[], date: string, verdict: string): string {
  return `Registry check: ${authorities.join(' and ')}, ${date}; ${verdict}.`;
}

/** The register that owns a DOI, per the identifier itself. */
function authoritiesOf(doi: string | undefined): Authority[] {
  if (doi === undefined) return ['Crossref', 'DataCite'];
  const lower = doi.toLowerCase();
  if (lower.startsWith('10.5281/') || lower.startsWith('10.48550/')) return ['DataCite'];
  return ['Crossref'];
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ *
 * --check: the offline consistency gate
 * ------------------------------------------------------------------ */

export interface ClauseFinding {
  id: string;
  reason: string;
}

export function checkRecords(items: CslItem[], today: string = todayUtc()): ClauseFinding[] {
  const findings: ClauseFinding[] = [];
  for (const item of items) {
    const id = item.id ?? '(record without id)';
    const note = item.note;
    if (note === undefined) {
      findings.push({ id, reason: 'no note: the registry evidence clause is missing (run the live pass and stamp)' });
      continue;
    }
    const matches = note.match(new RegExp(CLAUSE_RE.source, 'g')) ?? [];
    if (matches.length === 0) {
      findings.push({ id, reason: 'no `Registry check: …` clause in the note (run the live pass and stamp)' });
      continue;
    }
    if (matches.length > 1) {
      findings.push({ id, reason: `carries ${matches.length} registry clauses; exactly one is allowed` });
      continue;
    }
    const m = CLAUSE_RE.exec(note);
    if (m === null) continue; // unreachable; keeps TypeScript honest
    const [, authorityText, date, verdict] = m;

    // Date: real ISO day, never in the future.
    if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      findings.push({ id, reason: `clause date ${date} is not an ISO day` });
    } else if (date > today) {
      findings.push({ id, reason: `clause date ${date} is in the future (today ${today})` });
    }

    // Authority must be the register that owns the record's identifier.
    const expected = authoritiesOf(item.DOI).join(' and ');
    if (authorityText !== expected) {
      findings.push({
        id,
        reason: `clause names ${authorityText} but the record's identifier belongs to ${expected}`,
      });
    }

    // The verdict must agree with the record's own identifier.
    if (verdict === VERDICT_FIELDS_MATCH && item.DOI === undefined) {
      findings.push({ id, reason: 'claims `fields match` but the record carries no DOI' });
    }
    if (verdict === VERDICT_NO_DOI && item.DOI !== undefined) {
      findings.push({ id, reason: 'claims `no DOI record` but the record carries a DOI' });
    }
  }
  return findings;
}

function runCheck(root: string): number {
  const file = join(root, DEFAULT_CSL);
  // Same skip contract as the validator: a repository without a CSL export is
  // not defective, so the gate skips with a message instead of breaking
  // `validate` there.
  if (!existsSync(file)) {
    if (root === '.') {
      console.log(`[verify-citations] no ${DEFAULT_CSL} in this repository — registry evidence check skipped`);
      return 0;
    }
    console.error(`[verify-citations] missing source: ${file}`);
    return 1;
  }
  const items = JSON.parse(readFileSync(file, 'utf8')) as CslItem[];
  const findings = checkRecords(items);
  for (const f of findings) console.error(`  ✗ ${f.id}: ${f.reason}`);
  const line = `[verify-citations] ${file}: ${items.length} items — ${findings.length} problem(s)${findings.length > 0 ? ' → FAIL' : ' ✓'}`;
  (findings.length > 0 ? console.error : console.log)(line);
  return findings.length > 0 ? 1 : 0;
}

/* ------------------------------------------------------------------ *
 * The live pass: registry fetch + field-by-field comparison
 * ------------------------------------------------------------------ */

type DiffKind = 'benign' | 'material';

interface FieldDiff {
  field: string;
  kind: DiffKind;
  record: string;
  registry: string;
  note?: string;
}

type Verdict = 'MATCH' | 'MISMATCH' | 'NO-DOI-NEGATIVE' | 'NO-DOI-CANDIDATE' | 'UNRESOLVED' | 'BLOCKED';

interface Row {
  id: string;
  doi?: string;
  verdict: Verdict;
  authority?: string; // URL actually queried, for the report
  diffs: FieldDiff[];
  detail: string;
}

/** Request pacing: every await goes through this, so the pair of registries
 * sees one request per REQUEST_INTERVAL_MS regardless of record count. */
let lastRequestAt = 0;
async function pace(): Promise<void> {
  const now = Date.now();
  const wait = lastRequestAt + REQUEST_INTERVAL_MS - now;
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
}

async function getJson(url: string): Promise<{ status: number; body: unknown | null }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await pace();
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'omega-pcf-citation-verify/1.0 (registry verification, one request per second)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.status === 429 || response.status >= 500) {
        if (attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
          continue;
        }
        return { status: response.status, body: null };
      }
      if (response.status === 404) return { status: 404, body: null };
      if (!response.ok) return { status: response.status, body: null };
      return { status: response.status, body: (await response.json()) as unknown };
    } catch {
      if (attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      return { status: 0, body: null };
    }
  }
  return { status: 0, body: null };
}

const encodeDoi = (doi: string): string => doi.split('/').map(encodeURIComponent).join('/');
const crossrefUrl = (doi: string): string => `https://api.crossref.org/works/${encodeDoi(doi)}`;
const dataCiteUrl = (doi: string): string => `https://api.datacite.org/dois/${encodeDoi(doi)}`;
const crossrefQuery = (title: string): string =>
  `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(title)}&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue`;
const dataCiteQuery = (title: string): string =>
  `https://api.datacite.org/dois?query=${encodeURIComponent(title)}&page[size]=5`;

/* --- normalisation helpers --------------------------------------- */

const norm = (value: string): string =>
  value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const normFamily = (value: string): string => norm(value);
const stripSep = (value: string): string => value.replace(/[–—-]/g, '-');
const leadingNumber = (value: string): string => {
  const m = /(\d+)/.exec(value);
  return m === null ? value : String(Number.parseInt(m[1], 10));
};

function recordYear(item: CslItem): number | undefined {
  return item.issued?.['date-parts']?.[0]?.[0];
}

function registryYears(sources: Record<string, (number[] | undefined)[]>): Map<number, string[]> {
  const years = new Map<number, string[]>();
  for (const [source, partsList] of Object.entries(sources)) {
    for (const parts of partsList ?? []) {
      const year = parts?.[0];
      if (typeof year === 'number') years.set(year, [...(years.get(year) ?? []), source]);
    }
  }
  return years;
}

function recordFamilies(item: CslItem): string[] {
  return (item.author ?? []).map(a => normFamily(a.family ?? a.literal ?? ''));
}

function firstDiff(field: string, kind: DiffKind, record: string, registry: string, note?: string): FieldDiff {
  return { field, kind, record, registry, ...(note === undefined ? {} : { note }) };
}

/** Crossref work types → CSL types; anything unmapped is not judged. */
const CROSSREF_TYPE_MAP: Record<string, string> = {
  'journal-article': 'article-journal',
  book: 'book',
  'book-chapter': 'chapter',
  'proceedings-article': 'paper-conference',
  monograph: 'book',
  report: 'report',
  thesis: 'thesis',
  'posted-content': 'article',
};

interface RegistryWork {
  title?: string;
  families: string[];
  years: Map<number, string[]>;
  container?: string;
  volume?: string;
  issue?: string;
  page?: string;
  articleNumber?: string;
  type?: string;
}

function fromCrossref(message: Record<string, any>): RegistryWork {
  // Crossref splits a subtitle into its own field; the work's full title is
  // `title: subtitle` (MAQRO deposits exactly this split), so the comparator
  // must join them or a complete record reads as a truncation.
  const baseTitle = Array.isArray(message.title) ? message.title[0] : undefined;
  const subtitle = Array.isArray(message.subtitle) ? message.subtitle[0] : undefined;
  const title =
    baseTitle === undefined ? undefined : subtitle === undefined ? String(baseTitle) : `${String(baseTitle)}: ${String(subtitle)}`;
  const families = (message.author ?? []).map((a: any) => normFamily(String(a.family ?? a.name ?? '')));
  const years = registryYears({
    'published-print': message['published-print']?.['date-parts'],
    'published-online': message['published-online']?.['date-parts'],
    issued: message.issued?.['date-parts'],
    created: message.created?.['date-parts']?.[0] !== undefined ? [message.created['date-parts'][0]] : [],
  });
  return {
    ...(title === undefined ? {} : { title }),
    families,
    years,
    ...(message['container-title']?.[0] ? { container: String(message['container-title'][0]) } : {}),
    ...(message.volume !== undefined ? { volume: String(message.volume) } : {}),
    ...(message.issue !== undefined ? { issue: String(message.issue) } : {}),
    ...(message.page !== undefined ? { page: String(message.page) } : {}),
    ...(message['article-number'] !== undefined ? { articleNumber: String(message['article-number']) } : {}),
    ...(typeof message.type === 'string' ? { type: message.type } : {}),
  };
}

function fromDataCite(attributes: Record<string, any>): RegistryWork {
  const titles: { title?: unknown; titleType?: unknown }[] = attributes.titles ?? [];
  const base = titles.find(t => t.titleType !== 'Subtitle')?.title ?? titles[0]?.title;
  const subtitles = titles.filter(t => t.titleType === 'Subtitle').map(t => String(t.title ?? ''));
  const title =
    base === undefined ? undefined : subtitles.length === 0 ? String(base) : `${String(base)}: ${subtitles.join(': ')}`;
  const families = (attributes.creators ?? []).map((c: any) =>
    normFamily(String(c.familyName ?? String(c.name ?? '').split(',')[0] ?? ''))
  );
  const years = registryYears({ publicationYear: [[attributes.publicationYear]] });
  return {
    ...(title === undefined ? {} : { title }),
    families,
    years,
    ...(attributes.container?.title ? { container: String(attributes.container.title) } : {}),
    ...(attributes.publisher ? { container: attributes.container?.title ?? String(attributes.publisher) } : {}),
    ...(attributes.volume ? { volume: String(attributes.volume) } : {}),
    ...(attributes.issue ? { issue: String(attributes.issue) } : {}),
    ...(attributes.container?.firstPage ? { page: String(attributes.container.firstPage) } : {}),
  };
}

/* --- the field-by-field comparison -------------------------------- */

function compareFields(item: CslItem, work: RegistryWork): FieldDiff[] {
  const diffs: FieldDiff[] = [];

  // Title: wording decides; case and punctuation are representation.
  if (work.title !== undefined && item.title !== undefined) {
    const r = norm(item.title);
    const g = norm(work.title);
    if (r !== g) {
      const oneInOther = r.includes(g) || g.includes(r);
      diffs.push(
        firstDiff('title', oneInOther ? 'material' : 'material', item.title, work.title,
          oneInOther ? 'one title contains the other (truncation or extension)' : 'wording differs')
      );
    } else if (item.title !== work.title) {
      diffs.push(firstDiff('title', 'benign', item.title, work.title, 'case/punctuation only'));
    }
  }

  // Authors: the record's family sequence must be the registry's, or its
  // prefix (the manuscript cites "et al." and the record keeps that list).
  if (work.families.length > 0) {
    const r = recordFamilies(item);
    const g = work.families;
    const same = r.length === g.length && r.every((f, i) => f === g[i]);
    const prefix = r.length <= g.length && r.every((f, i) => f === g[i]);
    if (!same && prefix) {
      diffs.push(firstDiff('author', 'benign', `${r.length} authors`, `${g.length} authors`, 'record keeps the abbreviated list; registry holds more'));
    } else if (!same) {
      const sortedSame = [...r].sort().join('|') === [...g].sort().join('|');
      diffs.push(
        firstDiff('author', 'material', r.join('; '), g.join('; '),
          sortedSame ? 'same names, different order' : 'names differ')
      );
    }
  }

  // Year: the record's year must be one the registry publishes (print, online,
  // issued, created); a print year the record does not carry is reported.
  if (work.years.size > 0) {
    const y = recordYear(item);
    if (y === undefined) {
      diffs.push(firstDiff('issued', 'material', '(no year)', [...work.years.keys()].join(', '), 'record carries no year'));
    } else if (!work.years.has(y)) {
      const sources = [...work.years.entries()].map(([yy, from]) => `${yy} (${from.join('/')})`).join(', ');
      diffs.push(firstDiff('issued', 'material', String(y), sources, 'no registry year equals the record'));
    } else if (work.years.get(y)?.every(src => src !== 'published-print' && src !== 'publicationYear')) {
      diffs.push(firstDiff('issued', 'benign', String(y), (work.years.get(y) ?? []).join('/'), 'year matches a non-print registry date'));
    }
  }

  // Venue: equal after normalisation; an abbreviation of it is representation.
  if (work.container !== undefined && item['container-title'] !== undefined) {
    const r = norm(item['container-title']);
    const g = norm(work.container);
    if (r !== g) {
      const compact = (s: string): string => s.replace(/[^a-z0-9]/g, '');
      const oneInOther = compact(r).includes(compact(g)) || compact(g).includes(compact(r));
      diffs.push(
        firstDiff('container-title', oneInOther ? 'benign' : 'material', item['container-title'], work.container,
          oneInOther ? 'abbreviation of the registry venue' : 'different venue')
      );
    } else if (item['container-title'] !== work.container) {
      diffs.push(firstDiff('container-title', 'benign', item['container-title'], work.container, 'case only'));
    }
  }

  // Volume / issue / page, with the two conventions the family keeps:
  // the JHEP style (issue in `volume`, article number in `page`) and the
  // start-page-only citation.
  const jhepConvention =
    work.volume !== undefined &&
    work.issue !== undefined &&
    item.volume !== undefined &&
    leadingNumber(item.volume) === leadingNumber(work.issue) &&
    item.issue === undefined;
  const yearNow = recordYear(item);

  if (work.volume !== undefined && item.volume !== undefined && item.volume !== work.volume) {
    const numericEqual = leadingNumber(item.volume) === leadingNumber(work.volume);
    const jhepOk = jhepConvention && String(work.volume) === String(yearNow);
    if (numericEqual) {
      diffs.push(firstDiff('volume', 'benign', item.volume, work.volume, 'zero-padding only'));
    } else if (jhepOk) {
      diffs.push(firstDiff('volume', 'benign', item.volume, work.volume, 'JHEP convention: issue in `volume` (registry deposits the year)'));
    } else {
      diffs.push(firstDiff('volume', 'material', item.volume, work.volume));
    }
  } else if (work.volume !== undefined && item.volume === undefined) {
    diffs.push(firstDiff('volume', 'benign', '(absent)', work.volume, 'omission, not a conflict'));
  }

  if (work.issue !== undefined && item.issue !== undefined && item.issue !== work.issue) {
    const numericEqual = leadingNumber(item.issue) === leadingNumber(work.issue);
    diffs.push(
      firstDiff('issue', numericEqual ? 'benign' : 'material', item.issue, work.issue,
        numericEqual ? 'zero-padding only' : undefined)
    );
  }

  if (item.page !== undefined) {
    const r = stripSep(item.page);
    if (work.page !== undefined) {
      const g = stripSep(work.page);
      const registryStart = g.split('-')[0];
      if (r !== g && leadingNumber(r) === leadingNumber(registryStart) && !g.includes('-')) {
        diffs.push(firstDiff('page', 'benign', item.page, work.page, 'same number'));
      } else if (r !== g && r === registryStart) {
        diffs.push(firstDiff('page', 'benign', item.page, work.page, 'start page of the registry range'));
      } else if (r !== g && leadingNumber(r) === leadingNumber(g) && !g.includes('-')) {
        diffs.push(firstDiff('page', 'benign', item.page, work.page, 'same number'));
      } else if (r !== g) {
        diffs.push(firstDiff('page', 'material', item.page, work.page));
      }
    } else if (work.articleNumber !== undefined) {
      if (leadingNumber(r) === leadingNumber(work.articleNumber)) {
        diffs.push(firstDiff('page', 'benign', item.page, work.articleNumber, 'registry deposits an article number in `page`'));
      } else {
        diffs.push(firstDiff('page', 'material', item.page, work.articleNumber, 'registry article number differs'));
      }
    } else {
      diffs.push(firstDiff('page', 'benign', item.page, '(absent)', 'the registry holds no pagination'));
    }
  } else if (work.page !== undefined || work.articleNumber !== undefined) {
    diffs.push(firstDiff('page', 'benign', '(absent)', work.page ?? work.articleNumber ?? '', 'omission, not a conflict'));
  }

  // Type: judged only through the closed Crossref map (DataCite's
  // resource-type vocabulary is not CSL's and is not judged here).
  if (work.type !== undefined) {
    const mapped = CROSSREF_TYPE_MAP[work.type];
    if (mapped !== undefined && item.type !== undefined && item.type !== mapped) {
      diffs.push(firstDiff('type', 'material', item.type, `${work.type} → ${mapped}`));
    }
  }

  return diffs;
}

/* --- no-DOI records: the negative search -------------------------- */

interface QueryHit {
  doi?: string;
  title?: string;
  year?: number;
  families: string[];
  source: 'Crossref' | 'DataCite';
}

function hitFamilies(hit: { family?: string }[]): string[] {
  return hit.map(h => normFamily(h.family ?? '')).filter(f => f !== '');
}

async function noDoiSearch(item: CslItem): Promise<{ hits: QueryHit[]; urls: string[] }> {
  const title = item.title ?? '';
  const hits: QueryHit[] = [];
  const urls: string[] = [crossrefQuery(title), dataCiteQuery(title)];

  const cr = await getJson(crossrefQuery(title));
  for (const work of (cr.body as any)?.message?.items ?? []) {
    hits.push({
      ...(typeof work.DOI === 'string' ? { doi: work.DOI } : {}),
      ...(Array.isArray(work.title) && work.title[0] ? { title: String(work.title[0]) } : {}),
      ...(typeof work.issued?.['date-parts']?.[0]?.[0] === 'number' ? { year: work.issued['date-parts'][0][0] } : {}),
      families: hitFamilies(work.author ?? []),
      source: 'Crossref',
    });
  }
  const dc = await getJson(dataCiteQuery(title));
  for (const attrs of (dc.body as any)?.data ?? []) {
    const a = attrs.attributes ?? {};
    hits.push({
      ...(typeof attrs.id === 'string' ? { doi: attrs.id } : {}),
      ...(a.titles?.[0]?.title ? { title: String(a.titles[0].title) } : {}),
      ...(typeof a.publicationYear === 'number' ? { year: a.publicationYear } : {}),
      families: (a.creators ?? []).map((c: any) => normFamily(String(c.familyName ?? ''))),
      source: 'DataCite',
    });
  }
  return { hits, urls };
}

/** A hit is a CANDIDATE only when the title and the year both match: a
 * reprint or a translation with the same title is a different artefact, and
 * CIT-001 rejected exactly those. */
function isCandidate(item: CslItem, hit: QueryHit): boolean {
  if (item.title === undefined || hit.title === undefined) return false;
  if (norm(item.title) !== norm(hit.title)) return false;
  const y = recordYear(item);
  return y === undefined || hit.year === undefined || hit.year === y;
}

/* --- the live pass ------------------------------------------------- */

async function runLive(root: string, budgetSeconds: number): Promise<Row[]> {
  const file = join(root, DEFAULT_CSL);
  const items = JSON.parse(readFileSync(file, 'utf8')) as CslItem[];
  const deadline = Date.now() + budgetSeconds * 1000;
  const rows: Row[] = [];

  for (const item of items) {
    const id = item.id ?? '(record without id)';
    if (Date.now() > deadline) {
      rows.push({ id, verdict: 'BLOCKED', diffs: [], detail: `runtime budget of ${budgetSeconds}s exhausted` });
      continue;
    }
    if (item.DOI === undefined) {
      const { hits, urls } = await noDoiSearch(item);
      const candidates = hits.filter(hit => isCandidate(item, hit));
      const top = hits.slice(0, 3).map(h => `${h.source} ${h.doi ?? '?'} "${h.title ?? '?'}" (${h.year ?? '?'})`);
      if (candidates.length > 0) {
        rows.push({
          id,
          verdict: 'NO-DOI-CANDIDATE',
          authority: urls.join(' ; '),
          diffs: [firstDiff('DOI', 'material', '(absent)', candidates[0].doi ?? '?', 'title+year match a registry record')],
          detail: `candidate: ${candidates.map(c => `${c.source} ${c.doi}`).join(', ')} — report, never auto-add`,
        });
      } else {
        rows.push({
          id,
          verdict: 'NO-DOI-NEGATIVE',
          authority: urls.join(' ; '),
          diffs: [],
          detail: `negative (top hits rejected on title/year): ${top.join(' | ') || 'no hits'}`,
        });
      }
      continue;
    }

    const authority: Authority = authoritiesOf(item.DOI)[0];
    const url = authority === 'DataCite' ? dataCiteUrl(item.DOI) : crossrefUrl(item.DOI);
    const { status, body } = await getJson(url);
    if (body === null && status !== 404 && status !== 0 && status < 500 && status !== 429) {
      rows.push({ id, doi: item.DOI, verdict: 'BLOCKED', authority: url, diffs: [], detail: `HTTP ${status} from ${authority}` });
      continue;
    }
    if (status === 404) {
      rows.push({
        id,
        doi: item.DOI,
        verdict: 'UNRESOLVED',
        authority: url,
        diffs: [firstDiff('DOI', 'material', item.DOI, `HTTP 404 at ${authority}`, 'the identifier does not resolve')],
        detail: 'DOI does not resolve in the owning register — finding, never silently repaired',
      });
      continue;
    }
    if (body === null) {
      rows.push({ id, doi: item.DOI, verdict: 'BLOCKED', authority: url, diffs: [], detail: `HTTP ${status} after retry` });
      continue;
    }
    // Shape guard: a 200 whose payload lacks the expected node is not an
    // answer, and an unanswered register must never read as a verification.
    const payload = authority === 'DataCite' ? (body as any)?.data?.attributes : (body as any)?.message;
    if (payload === undefined || payload === null) {
      rows.push({ id, doi: item.DOI, verdict: 'BLOCKED', authority: url, diffs: [], detail: `HTTP ${status} with an unexpected ${authority} payload shape` });
      continue;
    }
    const work = authority === 'DataCite' ? fromDataCite(payload) : fromCrossref(payload);
    const diffs = compareFields(item, work);
    const material = diffs.filter(d => d.kind === 'material');
    rows.push({
      id,
      doi: item.DOI,
      verdict: material.length > 0 ? 'MISMATCH' : 'MATCH',
      authority: url,
      diffs,
      detail: material.length > 0 ? material.map(d => `${d.field}: record "${d.record}" vs registry "${d.registry}"${d.note ? ` (${d.note})` : ''}`).join('; ') : '',
    });
  }
  return rows;
}

function printRows(rows: Row[]): void {
  console.log('\nkey | verdict | authority | findings');
  console.log('--- | --- | --- | ---');
  for (const row of rows) {
    console.log(
      `${row.id} | ${row.verdict} | ${row.authority ?? '—'} | ${row.detail || (row.diffs.length > 0 ? row.diffs.map(d => `${d.field} (${d.kind})`).join(', ') : 'none')}`
    );
  }
  const counts = rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.verdict] = (acc[row.verdict] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`\n[counts] ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')} (total ${rows.length})`);
}

/* --stamp ----------------------------------------------------------- */

function withClause(note: string | undefined, text: string): string {
  if (note === undefined || note === '') return text;
  const separator = /\s$/.test(note) ? '' : /[.!?]$/.test(note) ? ' ' : '. ';
  return `${note}${separator}${text}`;
}

function stampClause(note: string | undefined, text: string): string {
  if (note !== undefined && CLAUSE_RE.test(note)) return note;
  return withClause(note, text);
}

function runStamp(root: string, rows: Row[], report: string | undefined, refresh: boolean): number {
  const file = join(root, DEFAULT_CSL);
  const source = readFileSync(file, 'utf8');
  const items = JSON.parse(source) as CslItem[];
  const date = todayUtc();
  const blocked: string[] = [];

  for (const row of rows) {
    const item = items.find(candidate => candidate.id === row.id);
    if (item === undefined) {
      blocked.push(`${row.id}: record not found`);
      continue;
    }
    if (row.verdict === 'BLOCKED') {
      blocked.push(`${row.id}: no answer from the register (${row.detail})`);
      continue;
    }
    let verdict: string;
    if (row.verdict === 'MATCH') verdict = VERDICT_FIELDS_MATCH;
    else if (row.verdict === 'NO-DOI-NEGATIVE') verdict = VERDICT_NO_DOI;
    else {
      if (report === undefined) {
        blocked.push(`${row.id}: discrepancy needs --report CIT-NNN`);
        continue;
      }
      verdict = verdictDiscrepancy(report);
    }
    const next = refresh
      ? withClause((item.note ?? '').replace(new RegExp(CLAUSE_RE.source), '').trim(), clause(authoritiesOf(item.DOI), date, verdict))
      : stampClause(item.note, clause(authoritiesOf(item.DOI), date, verdict));
    if (next !== item.note) item.note = next;
  }

  const rendered = `${JSON.stringify(items, null, 2)}\n`;
  if (rendered !== source) writeFileSync(file, rendered);
  console.log(
    `[verify-citations] ${file}: ${rows.length} rows processed — ${rendered === source ? 'notes already carry the clauses' : 'clauses embedded'}; ${blocked.length} not stamped`
  );
  for (const line of blocked) console.error(`  ✗ not stamped: ${line}`);
  return blocked.length > 0 ? 1 : 0;
}

/* ------------------------------------------------------------------ *
 * CLI
 * ------------------------------------------------------------------ */

function main(argv: string[]): Promise<number> | number {
  const check = argv.includes('--check');
  const live = argv.includes('--live');
  const stamp = argv.includes('--stamp');
  const refresh = argv.includes('--refresh');
  const rootAt = argv.indexOf('--root');
  const root = rootAt >= 0 ? argv[rootAt + 1] ?? '.' : '.';
  const budgetAt = argv.indexOf('--budget');
  const budget = budgetAt >= 0 ? Number(argv[budgetAt + 1]) : DEFAULT_BUDGET_S;
  const reportAt = argv.indexOf('--report');
  const report = reportAt >= 0 ? argv[reportAt + 1] : undefined;

  if (!check && !live && !stamp) {
    console.error('usage: verify-citations.ts --check | --live | --stamp [--report CIT-NNN] [--refresh] [--root <dir>] [--budget <sec>]');
    return 2;
  }
  if (check && (live || stamp)) {
    console.error('[verify-citations] --check is the offline gate; it cannot be combined with --live/--stamp');
    return 2;
  }
  if (refresh && !stamp) {
    console.error('[verify-citations] --refresh only applies to --stamp');
    return 2;
  }
  if (!existsSync(join(root, DEFAULT_CSL))) {
    if (root === '.') {
      console.log(`[verify-citations] no ${DEFAULT_CSL} in this repository — skipped`);
      return 0;
    }
    console.error(`[verify-citations] missing source: ${join(root, DEFAULT_CSL)}`);
    return 1;
  }

  if (check) return runCheck(root);

  if (!Number.isFinite(budget) || budget <= 0) {
    console.error('[verify-citations] --budget must be a positive number of seconds');
    return 2;
  }

  return (async (): Promise<number> => {
    const rows = await runLive(root, budget);
    printRows(rows);
    const findings = rows.filter(row => row.verdict !== 'MATCH' && row.verdict !== 'NO-DOI-NEGATIVE');
    if (stamp) {
      const writeStatus = runStamp(root, rows, report, refresh);
      return writeStatus;
    }
    if (findings.length > 0) {
      console.error(`[verify-citations] ${findings.length} finding(s) — reported, never auto-fixed`);
      return 1;
    }
    return 0;
  })();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  Promise.resolve(main(process.argv.slice(2)))
    .then(code => {
      process.exitCode = code;
    })
    .catch(error => {
      console.error(`[verify-citations] ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    });
}
