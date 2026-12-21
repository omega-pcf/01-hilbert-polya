# CIT-001 — Registry verification of the 134 records: the propagation wave's live pass and its 30 findings

| Field | Value |
|---|---|
| **id** | `CIT-001` |
| **title** | Registry verification of the 134 records: the propagation wave's live pass and its 30 findings |
| **status** | applied |
| **date** | 2026-12-20 |
| **version** | 1.0 |
| **repository** | `01-hilbert-polya` at the wave head of `wave/q7-propagation` |

**Scope.** The findings of ONE live pass of
`scripts/tasks/verify-citations.ts --live` over all 134 records of
`citation.csl.json`, run by the propagation wave that carries the
verification process from `08-sp-clock` to this repository. The report
itemises every row the pass made a FINDING (18 `MISMATCH`, 11
`NO-DOI-CANDIDATE`, 1 `UNRESOLVED`) with the register's own values
quoted, so that the stamped clauses of those rows read
`discrepancy reported (CIT-001)`. No record field was edited by this
wave: the only change to `citation.csl.json` is the embedded clause. The
40 `MATCH` rows carry `fields match` and the 64 `NO-DOI-NEGATIVE` rows
carry `no DOI record (negative title search)`; neither is itemised here.

## Method

- Resolve: a `10.5281`/`10.48550` DOI at DataCite, every other `10.x` DOI
  at Crossref, a record with no DOI to the negative title search (both
  routes are the script's own; one request per 1.1 s, one retry, a 900 s
  runtime budget, every record answered — 0 blocked).
- Compare field by field: `title`, `author` family sequence, `issued`
  year, `container-title`, `volume`/`issue`/`page`, `type` through the
  closed Crossref→CSL map; case and punctuation are representation.
- The `donsetch search` second path over the no-DOI rows was NOT run by
  this wave (the tool is not available in this session); the two
  in-script routes are the ones quoted in the pass's own table, and the
  second path stays open as an open item, without affecting any clause.

## Counts

| Quantity | Value |
|---|---|
| records verified | 134 of 134 |
| records with a DOI | 59 — 40 `MATCH`, 18 `MISMATCH`, 1 `UNRESOLVED` |
| records without a DOI | 75 — 64 `NO-DOI-NEGATIVE`, 11 `NO-DOI-CANDIDATE` |
| `MISMATCH` (finding) | **18** |
| `NO-DOI-CANDIDATE` (finding) | **11** |
| `UNRESOLVED` (finding) | **1** |
| `BLOCKED` | 0 |
| records edited by this wave | 0 — report, never fix |

## The 30 findings, with the register's own values

| key | verdict | authority | finding |
|---|---|---|---|
| `weierstrass76` | MISMATCH | https://api.crossref.org/works/10.1007/978-3-662-43012-5_1 | issued: record "1876" vs registry "1900 (published-print/issued), 2013 (created)" (no registry year equals the record); type: record "book" vs registry "book-chapter → chapter" |
| `argand1874essai` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Essai%20sur%20une%20mani%C3%A8re%20de%20repr%C3%A9senter%20les%20quantit%C3%A9s%20imaginaires%20dans%20les%20constructions%20g%C3%A9om%C3%A9triques&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Essai%20sur%20une%20mani%C3%A8re%20de%20repr%C3%A9senter%20les%20quantit%C3%A9s%20imaginaires%20dans%20les%20constructions%20g%C3%A9om%C3%A9triques&page[size]=5 | candidate: DataCite 10.3931/e-rara-61562 — report, never auto-add |
| `lawvere69` | MISMATCH | https://api.crossref.org/works/10.1007/BFb0080769 | container-title: record "Category Theory, Homology Theory and their Applications II" vs registry "Lecture Notes in Mathematics" (different venue); type: record "paper-conference" vs registry "book-chapter → chapter" |
| `hecke20` | MISMATCH | https://api.crossref.org/works/10.1007/BF01612081 | title: record "Eine neue Art von Zetafunktionen und ihre Beziehungen zur Verteilung der Primzahlen. (Zweite Mitteilung.)" vs registry "Вращательно-колеБат ельная энергия плоск ойX 2 Y 2 Z 2 симметричной моле кулы" (wording differs); author: record "hecke" vs registry "hálová" (names differ); issued: record "1920" vs registry "1958 (published-print/issued), 2005 (created)" (no registry year equals the record); container-title: record "Mathematische Zeitschrift" vs registry "Czechoslovak Journal of Physics" (different venue); volume: record "6" vs registry "8"; page: record "11-51" vs registry "484-484" |
| `hasse34` | MISMATCH | https://api.crossref.org/works/10.1007/BF02940685 | title: record "Abstrakte Begründung der komplexen Multiplikation und Riemannsche Vermutung in Funktionenkörpern" vs registry "Abstrakte begründung der komplexen multiplikation und riemannsche vermutung in funktionenkörpern: Vorträge, gehalten auf Einladung des Mathematischen Seminars der Hamburgischen Universität am 5., 6., 8., 9. Februar 1934." (one title contains the other (truncation or extension)) |
| `odlyzko01` | UNRESOLVED | https://api.crossref.org/works/10.1090/conm/290/04746 | DOI does not resolve in the owning register — finding, never silently repaired |
| `dirichlet39` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Recherches%20sur%20diverses%20applications%20de%20l'Analyse%20infinitesimale%20%C3%A0%20la%20th%C3%A9orie%20des%20Nombres.&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Recherches%20sur%20diverses%20applications%20de%20l'Analyse%20infinitesimale%20%C3%A0%20la%20th%C3%A9orie%20des%20Nombres.&page[size]=5 | candidate: Crossref 10.1515/crll.1839.19.324 — report, never auto-add |
| `vonneumann32` | MISMATCH | https://api.crossref.org/works/10.1007/978-3-642-61409-5 | author: record "neumann" vs registry "von neumann" (names differ); issued: record "1932" vs registry "1996 (published-print/issued), 2011 (created)" (no registry year equals the record) |
| `baez09` | MISMATCH | https://api.crossref.org/works/10.1007/978-3-642-12821-9_2 | issued: record "2011" vs registry "2010 (published-print/published-online/issued/created)" (no registry year equals the record); container-title: record "New Structures for Physics" vs registry "Lecture Notes in Physics" (different venue) |
| `borwein08` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=The%20Riemann%20hypothesis%3A%20a%20resource%20for%20the%20afficionado%20and%20virtuoso%20alike&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=The%20Riemann%20hypothesis%3A%20a%20resource%20for%20the%20afficionado%20and%20virtuoso%20alike&page[size]=5 | candidate: Crossref 10.5860/choice.45-6847 — report, never auto-add |
| `zorn41` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Alternative%20Rings%20and%20Related%20Questions%20I%3A%20Existence%20of%20the%20Radical&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Alternative%20Rings%20and%20Related%20Questions%20I%3A%20Existence%20of%20the%20Radical&page[size]=5 | candidate: Crossref 10.2307/1969256 — report, never auto-add |
| `arveson02` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=A%20short%20course%20on%20spectral%20theory&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=A%20short%20course%20on%20spectral%20theory&page[size]=5 | candidate: Crossref 10.1007/b97227 — report, never auto-add |
| `borger11` | MISMATCH | https://api.crossref.org/works/10.2140/ant.2011.5.231 | container-title: record "Algebra & Number Theory" vs registry "Algebra &amp; Number Theory" (different venue) |
| `lopezpena09torified` | MISMATCH | https://api.crossref.org/works/10.1007/s00209-009-0638-0 | title: record "Torified varieties and their geometries over 𝔽₁" vs registry "Torified varieties and their geometries over $${\mathbb{F}_1}$$" (wording differs) |
| `ji15` | MISMATCH | https://api.crossref.org/works/10.4310/ICCM.2015.v3.n2.a5 | title: record "The Story of Riemann's Moduli Space" vs registry "The Story of Reimann’s Moduli Space" (wording differs) |
| `adler1996quaternionic` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Quaternionic%20quantum%20mechanics%20and%20quantum%20fields&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Quaternionic%20quantum%20mechanics%20and%20quantum%20fields&page[size]=5 | candidate: Crossref 10.1063/1.2807659 — report, never auto-add |
| `martinlof75` | MISMATCH | https://api.crossref.org/works/10.1016/S0049-237X(08)71945-1 | container-title: record "Logic Colloquium '73" vs registry "Studies in Logic and the Foundations of Mathematics" (different venue) |
| `tarski52` | MISMATCH | https://api.crossref.org/works/10.2307/2267705 | title: record "A Decision Method for Elementary Algebra and Geometry" vs registry "Kurt Gödel. The consistency of the axiom of choice and the generalized continuum-hypothesis with the axioms of set theory. Annals of Mathematics studies, no. 3. Second printing, lithoprinted. Princeton University Press, Princeton1951, 69 pp." (wording differs); author: record "tarski" vs registry "henkin" (names differ); page: record "207-207" vs registry "207-208" |
| `soule03` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Les%20vari%C3%A9t%C3%A9s%20sur%20le%20corps%20%C3%A0%20un%20%C3%A9l%C3%A9ment&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Les%20vari%C3%A9t%C3%A9s%20sur%20le%20corps%20%C3%A0%20un%20%C3%A9l%C3%A9ment&page[size]=5 | candidate: DataCite 10.48550/arxiv.math/0304444 — report, never auto-add |
| `connes98` | MISMATCH | https://api.crossref.org/works/10.1088/1126-6708/1998/02/003 | title: record "Noncommutative Geometry and Matrix Theory: Compactification on Tori" vs registry "Noncommutative geometry and Matrix theory" (one title contains the other (truncation or extension)) |
| `buium05` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Arithmetic%20Differential%20Equations&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Arithmetic%20Differential%20Equations&page[size]=5 | candidate: Crossref 10.1090/surv/118 — report, never auto-add |
| `REED1972249` | MISMATCH | https://api.crossref.org/works/10.1016/B978-0-12-585001-8.50014-3 | title: record "VIII - Unbounded Operators" vs registry "Unbounded Operators" (one title contains the other (truncation or extension)) |
| `frobenius1878` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Ueber%20lineare%20Substitutionen%20und%20bilineare%20Formen&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Ueber%20lineare%20Substitutionen%20und%20bilineare%20Formen&page[size]=5 | candidate: Crossref 10.1515/crelle-1878-18788403, Crossref 10.1515/crll.1878.84.1 — report, never auto-add |
| `maldacena98` | MISMATCH | https://api.crossref.org/works/10.1023/A%3A1026654312961 | title: record "The Large-ℕ Limit of Superconformal Field Theories and Supergravity" vs registry "The Large-N Limit of Superconformal Field Theories and Supergravity" (wording differs) |
| `riemann1857` | MISMATCH | https://api.crossref.org/works/10.1515/crll.1857.54.115 | volume: record "54" vs registry "1857" |
| `connes99` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=Trace%20formula%20in%20noncommutative%20geometry%20and%20the%20zeros%20of%20the%20Riemann%20zeta%20function&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=Trace%20formula%20in%20noncommutative%20geometry%20and%20the%20zeros%20of%20the%20Riemann%20zeta%20function&page[size]=5 | candidate: Crossref 10.1007/s000290050042 — report, never auto-add |
| `godel31` | NO-DOI-CANDIDATE | https://api.crossref.org/works?query.bibliographic=%C3%9Cber%20formal%20unentscheidbare%20S%C3%A4tze%20der%20Principia%20Mathematica%20und%20verwandter%20Systeme%20I&rows=5&select=DOI,title,author,issued,container-title,page,volume,issue ; https://api.datacite.org/dois?query=%C3%9Cber%20formal%20unentscheidbare%20S%C3%A4tze%20der%20Principia%20Mathematica%20und%20verwandter%20Systeme%20I&page[size]=5 | candidate: Crossref 10.1007/bf01700692 — report, never auto-add |
| `hopf31` | MISMATCH | https://api.crossref.org/works/10.1007/BF01457962 | title: record "Über die Abbildungen der dreidimensionalen Sphäre auf die Kugelfläche" vs registry "�ber die Abbildungen der dreidimensionalen Sph�re auf die Kugelfl�che" (wording differs) |
| `artin24` | MISMATCH | https://api.crossref.org/works/10.1007/BF02954618 | title: record "Über eine neue Art von L-Reihen" vs registry "Über eine neue art vonL-Reihen" (wording differs) |
| `goertz14` | MISMATCH | https://api.crossref.org/works/10.1365/s13291-014-0088-4 | title: record "James Arthur: “The Endoscopic Classification of Representations. Orthogonal and Symplectic Groups”" vs registry "James Arthur: “The Endoscopic Classification of Representations. Orthogonal and Symplectic Groups”: Amer. Math. Soc., Colloquium Publications 61 (2013), 590 pp." (one title contains the other (truncation or extension)) |

The rows are classified as the pass classified them, and none of them is
repaired here: the record stays exactly as cited, and the fix — if the
author rules on one — is a separate, explicit act. The `UNRESOLVED` row
is the one identifier that does not resolve in its own register, which
the process treats as a material difference in its own right.

## Disposition

- The 30 findings are stamped `Registry check: <Authority>, 2026-12-20;
  discrepancy reported (CIT-001).`; the 40 matches carry `fields match`
  and the 64 negative rows `no DOI record (negative title search)`;
  `pnpm run csl:verify` re-checks every clause offline.
- Open: the `donsetch search` second path over the 75 no-DOI rows; the
  author's rulings on the 30 findings — an unresolvable DOI is never
  repaired by a wave, and neither is a record whose `type`, venue, year
  or title the register disagrees with.

---

## Related documents

- `docs/citations.md` §4 step 1 — the process this pass executes, named
  family-wide.
- `08-sp-clock` `docs/reports/20261220_CIT-002_61_record_registry_verification.md`
  — the first application of the process.


---

## Addendum (2026-12-21) — MATERIAL fixes applied

Applied on branch `wave/cit-material` under the operator's ruling on the
triage `CIT_TRIAGE_20261221`: every MATERIAL row of that triage is applied,
the `type` rows included at the triage's medium confidence, one rejection
noted below. The rows of this report stay untouched as the snapshot of the
pass; this section records the settlement.

| key | field | before | after | authority |
|---|---|---|---|---|
| `weierstrass76` | type | `book` | `chapter` | Crossref 10.1007/978-3-662-43012-5_1 (medium) |
| `hecke20` | DOI (and its `https://doi.org/…` URL mirror) | `10.1007/BF01612081` | `10.1007/BF01202991` | Crossref, 2026-12-21 |
| `odlyzko01` | DOI (and its URL mirror) | `10.1090/conm/290/04746` | `10.1090/conm/290/04578` | Crossref, 2026-12-21 |
| `tarski52` | DOI (and its URL mirror) | `10.2307/2267705` | `10.1525/9780520348097` | Crossref, 2026-12-21 (medium; operator approved) |

The venue and page fields of `tarski52` stay as cited (JSL 17(3):207): the
triage's open sub-question — book artefact or JSL notice of it — remains with
the owner. The registry `note` clauses of the four records are unchanged: each
still names the register that owns the new identifier.

Derived artifacts were regenerated with `pnpm run metadata`
(`src/bibliography.bib` and `CITATION.cff` follow the records; `.zenodo.json`
moves only in the reference and related-identifier lines these records drive
and is byte-identical across regeneration runs). Gates after the edit:
`csl:check`, `csl:verify`, `selfcitations:check`, `preprint-notes:check`
(where the repository carries it), `type-check`, `test:build` and the full
`validate`. Nothing was pushed; the work is a local `--no-ff` merge of
`wave/cit-material`.
