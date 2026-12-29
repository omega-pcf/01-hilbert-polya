# Changelog

## [2.9.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.8.0...v2.9.0) (2026-12-29)

### Features

* **artifacts:** port the per-artifact identity family files (RUL-001 P3) ([5d7ea1e](https://github.com/omega-pcf/01-hilbert-polya/commit/5d7ea1e6ca11e6ffc8c73cfd79145066f19c4be2))
* **build:** propagate F4+F5 (multi-artifact build) and the merged ∞ citation emitter ([d4a6165](https://github.com/omega-pcf/01-hilbert-polya/commit/d4a6165514ce3f03c61ed89158e7d8217f4b10bf))
* **citation:** word the CFF message for both audiences, skip verify:py without tests/ ([486f54f](https://github.com/omega-pcf/01-hilbert-polya/commit/486f54fdc2d01c144691ab3c8e05690fc9063434))
* **claims:** count the Spanish statement kinds (SPEC-001 §2) ([45cbb72](https://github.com/omega-pcf/01-hilbert-polya/commit/45cbb7222fb7fbe42a6ab8f84198b70eef034f62))
* **claims:** declare the 120 node estados in an overlay (WD-17 kept) ([ba81a57](https://github.com/omega-pcf/01-hilbert-polya/commit/ba81a57932ee9090e032d34c01e210ed94499b65))
* **claims:** emit omega-pcf/claims@1 from our own sources (SPEC-002 §7) ([dc0dd49](https://github.com/omega-pcf/01-hilbert-polya/commit/dc0dd49811e849a6e90937860833486a7f9f134f))
* **deposit:** versioned Dataverse records with an explicit subject (SPEC-006 §10.6) ([dc5b97c](https://github.com/omega-pcf/01-hilbert-polya/commit/dc5b97c5f2c752ba7bfc9456ac68314739d2fe04))
* **lean:** define Tstar and prove the divergence of the spectrum ([5f42dea](https://github.com/omega-pcf/01-hilbert-polya/commit/5f42deadc716b0fbabd358316babf4144d54b8dd))
* **metadata:** emit the preprint preferred-citation (R1, DEC-002 Q5) ([c0d0021](https://github.com/omega-pcf/01-hilbert-polya/commit/c0d0021b89472e016680d92977cda63f18856800))
* **release:** upsert DATE_RELEASED_DAY with the date the release writes ([d315de0](https://github.com/omega-pcf/01-hilbert-polya/commit/d315de0f883637e258c4ae68fb6abea089aa2a6a))

### Bug Fixes

* **abstract:** state the verified sample and the Riemann-von Mangoldt baseline ([bba25cd](https://github.com/omega-pcf/01-hilbert-polya/commit/bba25cdeed9c4844d0518b41da2dec052b6137e6))
* **build:** fail fast on a missing Docker client; byte-identity asserts by digest ([8e8599a](https://github.com/omega-pcf/01-hilbert-polya/commit/8e8599adcda15620a6ed07f14f1e315d4b90abed))
* **build:** fail fast when the docker daemon rejects the client (port of 12-holographic-bridge 8361325) ([da2a64a](https://github.com/omega-pcf/01-hilbert-polya/commit/da2a64a1202103c1323de49a7e9070f5a9612a12))
* **citation:** apply the MATERIAL registry fixes (CIT-001, triage 2026-12-21) ([3cc11f0](https://github.com/omega-pcf/01-hilbert-polya/commit/3cc11f01ae944437014acf951f9b432a8adbfd77))
* **citation:** carry the registry verification gate and its evidence ([028e5c3](https://github.com/omega-pcf/01-hilbert-polya/commit/028e5c3450e5497aea9d55040f3c72021888dcb3))
* **citations:** keep biblatex's protective brace group on literal-list fields ([8ed4e3f](https://github.com/omega-pcf/01-hilbert-polya/commit/8ed4e3fb0dae4fdec0b67ed025bc113467e40138))
* **citations:** re-date connes95 to 1994 (SIB-001, RUL-001 P5) ([77fc49e](https://github.com/omega-pcf/01-hilbert-polya/commit/77fc49ebce57e4792696133e17a4df403c401c70))
* **discussion:** compare T* with the smooth Riemann-von Mangoldt inversion ([951a69e](https://github.com/omega-pcf/01-hilbert-polya/commit/951a69ec0cb8259251e715232dfa4825709c0254))
* **layout:** drop the page break after the table of contents ([232cb1d](https://github.com/omega-pcf/01-hilbert-polya/commit/232cb1dcbd50a4aef916d68cbc3cf797b85a7b02))
* **metadata:** print the page-1 Received only while metadata.receivedDate is non-blank ([f60f4e4](https://github.com/omega-pcf/01-hilbert-polya/commit/f60f4e44baffd3e7483d1c3d298b6970de58c9ab))
* **metadata:** propagate DEC-002 — date-released and the printed Received become package.json projections (08 eb52c9d..36de36b) ([6c0189c](https://github.com/omega-pcf/01-hilbert-polya/commit/6c0189c047ef802f5aeb2ddf5aacb0a106f02022))
* **methods:** drop the unused RH hypothesis and state the Lean scope exactly ([072d499](https://github.com/omega-pcf/01-hilbert-polya/commit/072d49947f1043d33e0cad17aa9349ab6247ddd6))
* **results:** note the two heights where T* is closer than the smooth inverse ([cb75881](https://github.com/omega-pcf/01-hilbert-polya/commit/cb758816a5fb745cd2600f35f717bb6afa2bc19b))
* **results:** record the script sample and tabulate the classical comparators ([18298b3](https://github.com/omega-pcf/01-hilbert-polya/commit/18298b3a11e57c0d7b61812bf27299e6d19643ec))
* **results:** verify the declared 115-height sample and rebuild the range table ([16dd2aa](https://github.com/omega-pcf/01-hilbert-polya/commit/16dd2aaeba847676de90495942191f694d3efe58))
* **script:** derive the banner from the sample and print the RvM comparators ([12f331b](https://github.com/omega-pcf/01-hilbert-polya/commit/12f331b264c2d13cc65de8dace19d8db4b152756))
* **witness:** port the census span exclusion and refresh the manifest sha ([61dad49](https://github.com/omega-pcf/01-hilbert-polya/commit/61dad49ba9f5655bc105cd6d65652fc4c33ffb88))

## [2.8.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.7.0...v2.8.0) (2026-12-10)

### Features

* **deposit:** add the Figshare mirror dataplane (SPEC-006 phase 2) ([49a0e8a](https://github.com/omega-pcf/01-hilbert-polya/commit/49a0e8afc8323d32bc7bfdb1e295e9cc7f2ddcce))
* **deposit:** source the Dataverse contact email from package.json ([9cf6354](https://github.com/omega-pcf/01-hilbert-polya/commit/9cf63545ed1932b9b5d406467876ae5796e49703))

### Bug Fixes

* **deposit:** pin the live catalog hosts in the test ([9d0043d](https://github.com/omega-pcf/01-hilbert-polya/commit/9d0043db4ae53960946fad1321f12483d2afd7ff))
* **deposit:** point Harvard at omega-pcf and Recherche at its entrepot host ([96c2acb](https://github.com/omega-pcf/01-hilbert-polya/commit/96c2acbeac671102f957219ff90d1577b510f04e))
* **deposit:** read the Dataverse upload response in its real shape ([685ac7a](https://github.com/omega-pcf/01-hilbert-polya/commit/685ac7ae155d8a9b9f5f26de469a11424f588bff))
* **deposit:** tolerate gated Dataverse endpoints instead of failing ([eb39d9e](https://github.com/omega-pcf/01-hilbert-polya/commit/eb39d9ec863088d5c546e98296514468f5f78f0f))
* **release:** guard the pyproject bump and relock uv.lock ([8a966c7](https://github.com/omega-pcf/01-hilbert-polya/commit/8a966c7e867a9effb634f4541aa43b7161b85066))

## [2.7.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.6.0...v2.7.0) (2026-12-08)

### Features

* **build:** add pnpm run build:cleanup for on-demand artifact purging ([897f740](https://github.com/omega-pcf/01-hilbert-polya/commit/897f740b65518c2daf0f841f6cef40ab301b9105))
* **build:** date the document by the last change to its sources ([c069a93](https://github.com/omega-pcf/01-hilbert-polya/commit/c069a93731ee5b75d3df931f5b77f08107d2222c))
* **build:** derive the dev identifier from the source content ([f573fff](https://github.com/omega-pcf/01-hilbert-polya/commit/f573fff73bd593f4e91d721103cf70c406bb2232))
* **build:** derive the epoch from the source content ([d42d12b](https://github.com/omega-pcf/01-hilbert-polya/commit/d42d12bcc51be3f69333050ce96edd77fb24e304))
* **build:** extend build:cleanup to the derived release files ([034b73b](https://github.com/omega-pcf/01-hilbert-polya/commit/034b73b4b40337ccfe6143b73bbd281a02edb38c))
* **build:** extend build:cleanup to the derived release files ([c1c6cfc](https://github.com/omega-pcf/01-hilbert-polya/commit/c1c6cfc96e23ef34badbb60bc0feab8e71e36d93))
* **build:** skip csl validation when no csl file exists ([8c3254c](https://github.com/omega-pcf/01-hilbert-polya/commit/8c3254c81397ed58df99a5f4b0504f0aa175e7ef))
* **build:** skip the preprint notes when no csl file exists ([2393fd2](https://github.com/omega-pcf/01-hilbert-polya/commit/2393fd238fc1b7c5cf672aa650d31567808fd0bc))
* **build:** swap the pdf atomically after a successful compile ([8cf0e83](https://github.com/omega-pcf/01-hilbert-polya/commit/8cf0e838f9d937e282cae2ac1fb79e134e94da8a))
* **build:** validate the csl data against the official schema ([4215d9a](https://github.com/omega-pcf/01-hilbert-polya/commit/4215d9a204d19838720a1ca7bcd1626d2bf1f57b))
* **dataplane:** adopt the one-way data model (SPEC-006 phase 0) ([67b2e49](https://github.com/omega-pcf/01-hilbert-polya/commit/67b2e497743464a8d78dbc60c9872bcf10bd80d3))
* **keywords:** declare the printed keyword line and gate it against main.tex ([64c6330](https://github.com/omega-pcf/01-hilbert-polya/commit/64c6330268ae4f9f72a14453bb0b02ba1e2610f1))
* **release:** guard the published artifacts against the tag, locally ([d6e0e63](https://github.com/omega-pcf/01-hilbert-polya/commit/d6e0e6333d102f7d34ac5c489ec89f70e8fe864a))
* **release:** write the preprint version into the csl notes ([4d78c2d](https://github.com/omega-pcf/01-hilbert-polya/commit/4d78c2dcf120827068f7c98e24af37f68d36eba3))
* **typography:** port the witnessblock form to the family ([feaaa8e](https://github.com/omega-pcf/01-hilbert-polya/commit/feaaa8ec0e7bee172a8df3b6eaf98f2142e29841))

### Bug Fixes

* **build:** derive the printed date from the content epoch ([6df4b13](https://github.com/omega-pcf/01-hilbert-polya/commit/6df4b13214a0132917ec1c465784a3d46c723bb2))
* **build:** find docker when the shell PATH has lost the system directories ([f5a652c](https://github.com/omega-pcf/01-hilbert-polya/commit/f5a652ca97183c8f9359773cc7453be1b7804a48))
* **build:** keep the versioned pdf when the metadata sync purges the tree ([6e7fb40](https://github.com/omega-pcf/01-hilbert-polya/commit/6e7fb40305e0001d73f2bed6c04ea6636b3c5911))
* **build:** retry a spawn-level latexmk failure and name its cause ([cd8156d](https://github.com/omega-pcf/01-hilbert-polya/commit/cd8156d97f6d4cd487f6f65c390057ffbe650aeb))
* **citations:** normalize the notes of our own preprints ([8c09808](https://github.com/omega-pcf/01-hilbert-polya/commit/8c0980854d7862bf4cd45f7cfcae3be740f195fe))
* **citations:** set the real venues of the unverified entries ([a6b7458](https://github.com/omega-pcf/01-hilbert-polya/commit/a6b745857f04d560a1a7826de754938ef575ded2))
* **citations:** use article for preprints per csl appendix iii ([97b92b8](https://github.com/omega-pcf/01-hilbert-polya/commit/97b92b87b74a89f22f90491909a7926b6ef9a191))
* **citations:** use the canonical key for the odd-zeta companion ([fc5aff7](https://github.com/omega-pcf/01-hilbert-polya/commit/fc5aff7e0873cc66fbe02ec5391cba2aef292a3b))
* **figures:** pin the figure epoch so a release cannot drift the artifacts ([c0d5d9e](https://github.com/omega-pcf/01-hilbert-polya/commit/c0d5d9edd16ceb538832e7ddf2711c55d8bddec4))
* **manifest:** validate the exclusion registry and name the whole family ([75e6104](https://github.com/omega-pcf/01-hilbert-polya/commit/75e61045d98fca842f7b2aab6c2a746063a787f0))
* **metadata:** certify the derivations instead of verifying them ([8ca6570](https://github.com/omega-pcf/01-hilbert-polya/commit/8ca6570371005442e00289c0363c9820044a7581))
* **paper:** date the page from the first Zenodo deposit ([77da4ef](https://github.com/omega-pcf/01-hilbert-polya/commit/77da4ef5819bbb3dac65d86de1b6279d39a2652f))
* **paper:** state the certification instead of proving in lean ([3c36a4e](https://github.com/omega-pcf/01-hilbert-polya/commit/3c36a4e8b9d846b9954261a4dc65e049967f804d))
* **release:** date the release artifact by the release commit ([4c6b995](https://github.com/omega-pcf/01-hilbert-polya/commit/4c6b9954cb79f069715f4c10198ef25f6271e999))
* **release:** point the preprint notes at the canonical citation keys ([fa5f5d1](https://github.com/omega-pcf/01-hilbert-polya/commit/fa5f5d10274599237a7246f8459fd57d726498df))
* **release:** run non-interactive by design and keep the config loadable ([fc43d8c](https://github.com/omega-pcf/01-hilbert-polya/commit/fc43d8c28202e7d44a77575290dc717f458997be))
* **typography:** keep the scope note of a witness block out of the mark's colour ([750d49e](https://github.com/omega-pcf/01-hilbert-polya/commit/750d49e5136ca8a2fe44d5a6e7c4a9f8371ad6ba))
* **witness:** execute beta option A ([53357be](https://github.com/omega-pcf/01-hilbert-polya/commit/53357be6f4af31ac545ccdeca181394c13e65923))

## [2.6.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.5.4...v2.6.0) (2026-11-28)

### Features

* **build:** add the shared-file manifest gate ([e375c38](https://github.com/omega-pcf/01-hilbert-polya/commit/e375c382789ab93c3aab37d109d9f0cb36ef2120))
* **build:** generate the counts the living documents state ([f5eaa91](https://github.com/omega-pcf/01-hilbert-polya/commit/f5eaa9143c5b5124fe2d9ecfe9ae3c00ce984245))
* **build:** sync the count regions before the render and pin build.ts ([3e9723b](https://github.com/omega-pcf/01-hilbert-polya/commit/3e9723b5b2bf8d92865f6c975bc3dc7410272146))
* **citation:** port the selfcitations pipeline with the two-tier version token ([5755915](https://github.com/omega-pcf/01-hilbert-polya/commit/57559155a676254d4a7c8d894fc600152eecb383))
* **scripts:** generate the witness census and gate it in validate ([49ec955](https://github.com/omega-pcf/01-hilbert-polya/commit/49ec95564d25b7a8edd90cdd7e0b6cf464c1a1dc))

### Bug Fixes

* **build:** commit the clean version token and inject the dev suffix at build time ([db994d1](https://github.com/omega-pcf/01-hilbert-polya/commit/db994d1908b0b8fb9d5db2b3fa329ff59f0612a2))
* **build:** emit ReleaseConfig from the types generator ([ec2dc9b](https://github.com/omega-pcf/01-hilbert-polya/commit/ec2dc9b76245bb15a299c2e9ff4516b6580e076b))
* **citation:** align the CFF title typography (en-dash, Unicode F1) ([c89c673](https://github.com/omega-pcf/01-hilbert-polya/commit/c89c673620b6fd050baa54ba7a8a3cd9fe9a7a0c))
* **citations:** restore unicode math title in package.json root metadata (Zenodo title regenerates verbatim) ([a86ed4d](https://github.com/omega-pcf/01-hilbert-polya/commit/a86ed4d84ffceae4e4e59b1e756131a730eba56b))
* **citation:** stamp dates in the project timezone ([f59dc23](https://github.com/omega-pcf/01-hilbert-polya/commit/f59dc23c760409f7fe8ca054a2b17956e3af413b))
* **citation:** typeset the version token in monospace ([3474cea](https://github.com/omega-pcf/01-hilbert-polya/commit/3474cead6fe899ac9efb39245f0b7406cb8064bc))
* **citation:** unify the Grisales Herrera record to the Universidad del Tolima repository original ([3682c47](https://github.com/omega-pcf/01-hilbert-polya/commit/3682c47e9b3900bf52d1e444cb97a13536071567))
* **citation:** use the canonical en-dash title in cross-references ([08269a3](https://github.com/omega-pcf/01-hilbert-polya/commit/08269a361953a392439d8ce2727e5dd77bc522b1))
* **figures:** make the figure PDFs deterministic and text-extractable ([5cfb956](https://github.com/omega-pcf/01-hilbert-polya/commit/5cfb9568cf29b25ceea4d7e5eb800bafea0a3676))
* **frontmatter:** group amsart address and email blocks by institution ([d667293](https://github.com/omega-pcf/01-hilbert-polya/commit/d66729327a28ecc213fe0ef3f7896bef70b7f521))
* **frontmatter:** print the family date line with datename in bold and the version ([c43aa42](https://github.com/omega-pcf/01-hilbert-polya/commit/c43aa42973d57d15e0743de58fa275e21c1c2889))
* **lean:** port corpus to Lean/Mathlib v4.33.1 — synced with 02-odd-zeta fixes ([bb68c20](https://github.com/omega-pcf/01-hilbert-polya/commit/bb68c2077b8d8e0b82daf2e3ac7ed8b7792f87a6))
* **metadata:** sync CITATION.cff title from package.json on build ([b2a4f1f](https://github.com/omega-pcf/01-hilbert-polya/commit/b2a4f1f0851ad13d776e9225384c691d359b7079))
* **paper:** name the Grisales Herrera work by its Universidad del Tolima title ([354b8be](https://github.com/omega-pcf/01-hilbert-polya/commit/354b8be0115d4d6ecdf0076792634c0d2f6d76b6))
* **paper:** read the argument of \code as an arbitrary string ([846a3ac](https://github.com/omega-pcf/01-hilbert-polya/commit/846a3aceb44a4e42f1b4ef80c5162502bf8df4e6))
* **pipeline:** fail build on latexmk non-zero exit or empty biber .bbl (prevents silent success with stale PDF) ([d445b4c](https://github.com/omega-pcf/01-hilbert-polya/commit/d445b4ce4bc8bd7a2820b3ffdf6f7ac8d253a917))
* **pipeline:** rename generated bibliography keys by position ([1e7b085](https://github.com/omega-pcf/01-hilbert-polya/commit/1e7b085a8cb4265f61f5866006759ae045c3c873))
* **preamble:** define the canonical code macro ([847755c](https://github.com/omega-pcf/01-hilbert-polya/commit/847755c46fb4d710080720f99faf50e6cc89200a))

## [2.5.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.5.3...v2.5.4) (2026-07-31)

### Bug Fixes

* **csl:** drop language field from journal/book entries ([be402eb](https://github.com/omega-pcf/01-hilbert-polya/commit/be402eb47d7eb8912e44d9f6060fa43b9a5b8036))

### Chores

* regenerate metadata and PDF after language field removal ([3b3f4e5](https://github.com/omega-pcf/01-hilbert-polya/commit/3b3f4e5e2bb9ecec1fbdbed56e87137a8928836c))

## [2.5.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.5.2...v2.5.3) (2026-07-31)

### Bug Fixes

* **build:** use biblatex format, clean stale artifacts, surface latex errors ([f99428e](https://github.com/omega-pcf/01-hilbert-polya/commit/f99428e60f2efd64d45695ae60b3839f8be57f56))

### Chores

* regenerate metadata and PDF after biblatex format fix ([84ab9fd](https://github.com/omega-pcf/01-hilbert-polya/commit/84ab9fd7662bf64ac983517e2956a7b8184fa20c))
* update .gitignore (add /.hermes, build/src, lockfiles) ([182e300](https://github.com/omega-pcf/01-hilbert-polya/commit/182e3002123c9c9595fb2a82a2f494b53fdfb2bb))

## [2.5.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.5.1...v2.5.2) (2026-07-30)

### Bug Fixes

* **build:** use latexmk instead of manual pdflatex/biber ([3f8a8b7](https://github.com/omega-pcf/01-hilbert-polya/commit/3f8a8b731c68b187e07b6bd5547129db4b1d5670))

### Documentation

* standardize generic build pipeline docs ([35fd54a](https://github.com/omega-pcf/01-hilbert-polya/commit/35fd54a3610a20b434aabab3ede4385429a8d1a0))

## [2.5.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.5.0...v2.5.1) (2026-07-29)

### Bug Fixes

* **citation:** add doi to package.json, propagate via pipeline ([4d31826](https://github.com/omega-pcf/01-hilbert-polya/commit/4d318260f58ab161677da2303ff2517ce13748b2))
* **citation:** set Zenodo upload_type to publication/preprint ([33b920e](https://github.com/omega-pcf/01-hilbert-polya/commit/33b920e7028c60e1bbd690d6730bb90ee03ba879))

## [2.5.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.4.5...v2.5.0) (2026-07-29)

### Features

* **ci:** add Zenodo upload workflow via REST API ([798a819](https://github.com/omega-pcf/01-hilbert-polya/commit/798a819b574349b9bae9bdf1f58aa30b90ce15a0))

### Bug Fixes

* **citation:** replace invalid resource_type 'publication-technicalreport' with 'publication' ([b69d88c](https://github.com/omega-pcf/01-hilbert-polya/commit/b69d88c5c9199c77c699e6a4d91dde232bf69e81))

## [2.4.5](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.4.4...v2.4.5) (2026-07-29)

### Bug Fixes

* **citation:** remove invalid publication_type from .zenodo.json ([79bc9d4](https://github.com/omega-pcf/01-hilbert-polya/commit/79bc9d416ab6d37934822140350171cfe625d67e))

### Chores

* remove docs/archive directory ([f61a835](https://github.com/omega-pcf/01-hilbert-polya/commit/f61a835de0b61f0ffe1e57fac0a15fa4c4089a86))

## [2.4.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.4.3...v2.4.4) (2026-07-29)

### Bug Fixes

* **citation:** set upload_type to software for Zenodo ([51d2a88](https://github.com/omega-pcf/01-hilbert-polya/commit/51d2a88353c18fc5de28055214ded8a8b749556b))

## [2.4.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.4.2...v2.4.3) (2026-07-29)

### Bug Fixes

* **build:** clean stale LaTeX artifacts and tolerate pdflatex non-zero exit ([4e15302](https://github.com/omega-pcf/01-hilbert-polya/commit/4e153020b68d5d90499c43f08a8f18d23bfaf7a8))
* **citation:** fix doubled 'von' in von Neumann author name ([0c37c54](https://github.com/omega-pcf/01-hilbert-polya/commit/0c37c54c1bce403dc76ec47debd9acc63251e238))
* **citation:** normalize institution.country to ISO codes ([2fe1469](https://github.com/omega-pcf/01-hilbert-polya/commit/2fe14695cd120b3b6aafdb28bfe2ac5abf62a419))
* **citation:** regenerate build artifacts after von Neumann fix ([8649bda](https://github.com/omega-pcf/01-hilbert-polya/commit/8649bdaf13fcd0d6ec1dfdde5fd65be2f1da8e54))
* **citation:** repair CSL→Zenodo pipeline bugs ([d4ada92](https://github.com/omega-pcf/01-hilbert-polya/commit/d4ada9269cdb530e7015a3332096d5db05b819c2))
* **citations:** correct 7 metadata errors in 01-hilbert-polya ([a285d78](https://github.com/omega-pcf/01-hilbert-polya/commit/a285d788b0c9419fef665c82b740d3ca61d42967))

### Styles

* use muted red for linkcolor across all repos ([70bc590](https://github.com/omega-pcf/01-hilbert-polya/commit/70bc590cb13d51ad109fcdf043bd5541c4178145))

## [2.4.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.4.1...v2.4.2) (2026-07-13)

### Bug Fixes

* **citation:** use CSL id as BibTeX key via useIdAsLabel ([623358e](https://github.com/omega-pcf/01-hilbert-polya/commit/623358e61baf9141462fb5d8fce71dd5f4808a8f))
* **tex:** add hypersetup for colored hyperlinks ([58f342e](https://github.com/omega-pcf/01-hilbert-polya/commit/58f342e3af1a78531f9ba58186d2c54ffd199fa4))
* **tex:** add urlcolor=blue to hypersetup ([07d748a](https://github.com/omega-pcf/01-hilbert-polya/commit/07d748a713b850419f63cb5cd5293e0b36209c5b))
* **tex:** red cross-refs, blue citations (no green) ([23c64d3](https://github.com/omega-pcf/01-hilbert-polya/commit/23c64d36d096483d228d29c6a048222ae5efec81))
* **tex:** remove explicit hypersetup, amsart handles blue links natively ([4e36868](https://github.com/omega-pcf/01-hilbert-polya/commit/4e368680f3b5b55fa32d8659d8676279859a6183))

## [2.4.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.4.0...v2.4.1) (2026-05-19)

### Styles

* replace paragraph headings with bold inline text in discussion.tex ([799a83b](https://github.com/omega-pcf/01-hilbert-polya/commit/799a83b2d7264496d2626e480b42324f5e0cb382))

### Documentation

* remove prepared for CNTP mention from README ([e83a33d](https://github.com/omega-pcf/01-hilbert-polya/commit/e83a33d9aa7050639f75fa830a59fa9a7ac8a925))

## [2.4.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.8...v2.4.0) (2026-04-25)

### Features

* **zenodo:** add structured related identifiers for references with DOIs ([6209390](https://github.com/omega-pcf/01-hilbert-polya/commit/6209390bb3f1a26a317cbea0b579ffd9ab3f3a3e))

## [2.3.8](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.7...v2.3.8) (2026-04-25)

### Bug Fixes

* **auth:** correct Luz María affiliation to TTAMAYO ([56fafd4](https://github.com/omega-pcf/01-hilbert-polya/commit/56fafd497e55aff49bdf72d658d9d560077c4ad1))

## [2.3.7](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.6...v2.3.7) (2026-04-25)

### Bug Fixes

* **bib:** remove redundant TOC entry for references ([254da62](https://github.com/omega-pcf/01-hilbert-polya/commit/254da62932594cbc47a06d8ff61567cd3bb37537))

## [2.3.6](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.5...v2.3.6) (2026-04-24)

### Documentation

* update running head title for odd pages ([05a5071](https://github.com/omega-pcf/01-hilbert-polya/commit/05a5071815fe59b3888b84ecc0270fb1003dcee7))

## [2.3.5](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.4...v2.3.5) (2026-04-24)

### Bug Fixes

* **bib:** enable DOI and URL links in references using plainnat and natbib ([67671d0](https://github.com/omega-pcf/01-hilbert-polya/commit/67671d06effd412da584b7377a0da749a7eb77bc))
* **bib:** migrate to biblatex and biber for cleaner references ([e988ad5](https://github.com/omega-pcf/01-hilbert-polya/commit/e988ad5edd65cec530c0c1392a41b8be71b2cdb2))

### Documentation

* **ack:** correct Urs Schreiber and John Huerta attribution ([8d506c5](https://github.com/omega-pcf/01-hilbert-polya/commit/8d506c5783a13717e2f0a23183bb306c85f1de36))

## [2.3.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.3...v2.3.4) (2026-04-23)

### Bug Fixes

* correct keywords to match README with symbols ([cf96559](https://github.com/omega-pcf/01-hilbert-polya/commit/cf9655990bb332e1f01463a7b05ab2e02a5fd4bd))

## [2.3.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.2...v2.3.3) (2026-04-23)

### Styles

* add extended date metadata (received, last modified, compiled) ([2c1e71c](https://github.com/omega-pcf/01-hilbert-polya/commit/2c1e71c0c4eee245db43c42a07dea9630aa1573e))
* remove Compiled date field from frontmatter ([ca8d37e](https://github.com/omega-pcf/01-hilbert-polya/commit/ca8d37e91aa32399276987464734a76654bd164e))
* set Last modified date to \today for automatic updates ([45c78c9](https://github.com/omega-pcf/01-hilbert-polya/commit/45c78c9b3ae8e48d8cb60a6b9143b19d3735319c))

### Documentation

* update template information to amsart ([e80c8e0](https://github.com/omega-pcf/01-hilbert-polya/commit/e80c8e05ab3d2cc67e62ac6be0ae5b693a4a0aa5))

## [2.3.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.1...v2.3.2) (2026-04-19)

### Styles

* use shortened author list in headers to prevent overflow ([794428a](https://github.com/omega-pcf/01-hilbert-polya/commit/794428ac7fd4b2c40c6fd6612e9e588ef5087d90))

## [2.3.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.3.0...v2.3.1) (2026-04-19)

### Refinements

* migrate to vanilla amsart class and clean up journal-specific metadata ([66b48e0](https://github.com/omega-pcf/01-hilbert-polya/commit/66b48e07898d4081b0fd5730f30b183b1e095da7))

## [2.3.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.10...v2.3.0) (2026-04-19)

### Features

* add author email addresses for Itzel and Luz ([56f257b](https://github.com/omega-pcf/01-hilbert-polya/commit/56f257ba9aef3224047f4876147de5833b7fbf3f))

### Bug Fixes

* resolve blank email addresses by moving ead tags outside author tags ([96ffbc9](https://github.com/omega-pcf/01-hilbert-polya/commit/96ffbc9e5acd25a50e75f8cd9d88aab8845cfa5c))

## [2.2.10](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.9...v2.2.10) (2026-04-19)

### Styles

* final standardization of end-matter and disclosure sections ([6503439](https://github.com/omega-pcf/01-hilbert-polya/commit/6503439ba473dd057fc73e2b32910f51279bd5fc))
* restore table of contents inside frontmatter ([d616320](https://github.com/omega-pcf/01-hilbert-polya/commit/d6163205a28fa27459febd9864eff57846d3a48d))

## [2.2.9](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.8...v2.2.9) (2026-04-19)

### Styles

* remove table of contents and fix font leaks in frontmatter ([58a5e3c](https://github.com/omega-pcf/01-hilbert-polya/commit/58a5e3cc9219566bca2c5c74d4a1f9911a477bb9))

### Documentation

* update journal mentions from SIGMA to CNTP ([4a4ea4d](https://github.com/omega-pcf/01-hilbert-polya/commit/4a4ea4d7ae5d1bbc9a69b7c8d302e4d814a67085))

### Chores

* migrate manuscript to CNTP template ([ceee5b9](https://github.com/omega-pcf/01-hilbert-polya/commit/ceee5b935618fa5616f1d7e2a3c8c85b6b98308e))

## [2.2.8](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.7...v2.2.8) (2026-04-18)

## [2.2.7](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.6...v2.2.7) (2026-04-17)

## [2.2.6](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.5...v2.2.6) (2026-04-17)

### Documentation

* update affiliation in README.md and main.tex ([e95081c](https://github.com/omega-pcf/01-hilbert-polya/commit/e95081c7c6d4f25e672333a8a6f79c27bb1cba61))

### Chores

* synchronize F1 keyword and fix citation metadata task v2.2.5 ([5e21429](https://github.com/omega-pcf/01-hilbert-polya/commit/5e2142937e9af975c50a8671619320fcc57faf0e))

## [2.2.5](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.4...v2.2.5) (2026-04-14)

### Chores

* **citation:** updated publication year to 2026 in CSL data ([49e48f4](https://github.com/omega-pcf/01-hilbert-polya/commit/49e48f4da2260a6bd6d82d594c38fda5c5f6b36b))

## [2.2.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.3...v2.2.4) (2026-04-14)

### Refinements

* **metadata:** centralized abstracts in package.json and removed script-based sanitization ([b82121e](https://github.com/omega-pcf/01-hilbert-polya/commit/b82121eedea1349769684ef80bdc80efd1f0ac1f))

## [2.2.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.2...v2.2.3) (2026-04-14)

### Styles

* improve Zenodo reference string generation (alphabetical sorting, robust DOI/URL handling, more complete bibliographic data) constellations in 01-hilbert-polya ([0620d46](https://github.com/omega-pcf/01-hilbert-polya/commit/0620d469faad9b6290f183babfeeb0ff9088a18d))
* streamline Lean declaration counts in manuscript (remove from methods table, update appendix audit table) ([d1e4831](https://github.com/omega-pcf/01-hilbert-polya/commit/d1e4831c327bc2cc401ba745d0b3b15aefc3d854))

## [2.2.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.1...v2.2.2) (2026-04-14)

### Styles

* standardize first-page institution address (single-line with semicolon delimiters and explicit https protocol) ([7e3b15f](https://github.com/omega-pcf/01-hilbert-polya/commit/7e3b15f6dab0765e03c0818a5da88e9377793865))

## [2.2.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.2.0...v2.2.1) (2026-04-14)

### Styles

* apply Cambio 7 (resolve redundant background paragraphs/citations in §2.1) ([bc8db88](https://github.com/omega-pcf/01-hilbert-polya/commit/bc8db8826709f6696ad404aee461ca38c078afa4))
* final structural cleanup of §2.1 and §2.1.1 (remove redundant historical intro, correct moduli space definition placement) ([ea861e6](https://github.com/omega-pcf/01-hilbert-polya/commit/ea861e6113e9471c9c4f6d2030f9f20ac0d675ac))

## [2.2.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.1.2...v2.2.0) (2026-04-14)

### Features

* automate Unicode superscript to LaTeX conversion in citation pipeline ([c983182](https://github.com/omega-pcf/01-hilbert-polya/commit/c983182394a857638d5e2a148f6eb42c5ffcaa88))

### Bug Fixes

* use HTML sup tags for powers in CSL-JSON to ensure correct LaTeX rendering in bibliography ([c0cd9e1](https://github.com/omega-pcf/01-hilbert-polya/commit/c0cd9e1cad319f28a76184cbb3a6f19810c35119))

### Styles

* streamline project repository footnote in Results section; keeping full URL list only in Appendix ([2d629a7](https://github.com/omega-pcf/01-hilbert-polya/commit/2d629a7e1911dd10cf6f95d426f27a0ea805da2a))

### Refinements

* use verified bib keys (polya1982letter, Mitra2000QuantumFT) and remove duplicates ([3f1cc12](https://github.com/omega-pcf/01-hilbert-polya/commit/3f1cc125664ecfc650d014b3b8df6a7c308ad016))

### Chores

* synchronize metadata artifacts after successful build with automated superscripts ([1aefc47](https://github.com/omega-pcf/01-hilbert-polya/commit/1aefc47a29c2c032996011ac43b68aec4055d4cb))

## [2.1.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.1.1...v2.1.2) (2026-04-14)

### Documentation

* add Andrew Odlyzko to acknowledgments for computational verification and historical record preservation ([ad50565](https://github.com/omega-pcf/01-hilbert-polya/commit/ad50565c571dfea36af7d57180575581bb793363))
* add Mitra-Dyson citation and sync abstract/keywords with torus-string characterization ([c587803](https://github.com/omega-pcf/01-hilbert-polya/commit/c587803a291109b03ba0ec561184fbefe66714b0))
* refine abstract keywords and refactor background moduli genealogy into granular segments ([e9640ba](https://github.com/omega-pcf/01-hilbert-polya/commit/e9640ba6ef9d7dd263b3516a38cfa843630fdbd6))

### Refinements

* move antiquity moduli precedents to general introduction of 2.1 ([7aeb69f](https://github.com/omega-pcf/01-hilbert-polya/commit/7aeb69f97e1393ade7bc5b071465a777c11d5131))
* remove cohomological from scope and limitations for broader focus ([b730c68](https://github.com/omega-pcf/01-hilbert-polya/commit/b730c68306188513053f06b2edffb3238faaeb3d))
* streamline figure captions by removing theoretical explanations and normalizing phi notation ([ca09a0d](https://github.com/omega-pcf/01-hilbert-polya/commit/ca09a0db7fc92cd4a773db947b600dd78b4dc6f6))

## [2.1.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.1.0...v2.1.1) (2026-04-13)

### Documentation

* add research division website to author affiliations ([f8dacb1](https://github.com/omega-pcf/01-hilbert-polya/commit/f8dacb1f7d5d13ae06c3c38e2413ac4aa9715807))
* correct keyword 'Modular spaces' to 'Moduli spaces' for technical accuracy ([f1f18d2](https://github.com/omega-pcf/01-hilbert-polya/commit/f1f18d2f21c2874ec489ec544ddaab23a0336fe1))
* document release workflow in README ([3d6465b](https://github.com/omega-pcf/01-hilbert-polya/commit/3d6465b31e1b5f80d21a889802ef5d886bc013ed))
* emphasize Zenodo and auditability in release workflow ([b013ea8](https://github.com/omega-pcf/01-hilbert-polya/commit/b013ea8c3ae43e52d3c7f2b03f047346ffc966b3))
* polish README math notation for better Markdown rendering (golden -> phi, Rpcf -> R_PCF) ([ede9ea7](https://github.com/omega-pcf/01-hilbert-polya/commit/ede9ea70e7467ac2dfad4b472c42b81c8ab4b0bc))
* promote citation section to follow abstract in 01 README ([097fb72](https://github.com/omega-pcf/01-hilbert-polya/commit/097fb721794de2f9e1bfe7b5b1585a43391316d5))
* synchronize README abstract and keywords with LaTeX source ([363182c](https://github.com/omega-pcf/01-hilbert-polya/commit/363182c77e98666e2abd1dc3162bab8964f94b53))

## [2.1.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.10...v2.1.0) (2026-04-13)

### Features

* **scripts:** restore and modernize manuscript audit tool ([06a5f6b](https://github.com/omega-pcf/01-hilbert-polya/commit/06a5f6bdf40ebea50cf10dbc48e3fa778fdc42ee))

## [2.0.10](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.9...v2.0.10) (2026-04-13)

### Documentation

* finalize keyword indexing and synchronize README with abstract ([7aabc47](https://github.com/omega-pcf/01-hilbert-polya/commit/7aabc471e6365e47c65f69a18f8f4fa98d49bdad))
* synchronize CITATION.cff, .zenodo.json, and package.json metadata ([443ac7f](https://github.com/omega-pcf/01-hilbert-polya/commit/443ac7f914bddb4abd37395fb5e7b2e49b13a8d4))
* update package.json keywords to match project indexing ([ccf7703](https://github.com/omega-pcf/01-hilbert-polya/commit/ccf77033d7f1c0069098661286a1048011e2a086))

## [2.0.9](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.8...v2.0.9) (2026-04-13)

### Styles

* remove bold from Lean 4 in abstract ([830f312](https://github.com/omega-pcf/01-hilbert-polya/commit/830f31276f80e29cf91dea5d0e17855a3a40f3e0))

### Build System

* standardizing bibliographic metadata and manuscript formatting ([0e0563b](https://github.com/omega-pcf/01-hilbert-polya/commit/0e0563b21cf734ffba0082d967523709e7c6662f))

## [2.0.8](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.7...v2.0.8) (2026-04-12)

## [2.0.7](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.6...v2.0.7) (2026-04-12)

### Documentation

* revert unauthorized quantum chaos interpretations from fe43111 to restore manuscript parity ([cc6e0c8](https://github.com/omega-pcf/01-hilbert-polya/commit/cc6e0c802ac24987a486c3fa9a2b87d8dbc63266))

### Refinements

* refine T* operator description to avoid reductionist terminology ([033d2d9](https://github.com/omega-pcf/01-hilbert-polya/commit/033d2d9f5465588d320f03049b12dfa7c70040b9))

## [2.0.6](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.5...v2.0.6) (2026-04-12)

### Documentation

* balanced bibliometric optimization of manuscript metadata ([96bbcd3](https://github.com/omega-pcf/01-hilbert-polya/commit/96bbcd31a7dd6c096948123f7f8cd012c9915507))
* optimize keyword metadata and clarify deterministic nature of PCF ([fe43111](https://github.com/omega-pcf/01-hilbert-polya/commit/fe431115ab05134d0352ec39118ff64624077f16))
* provide both text and bibtex citation formats in README ([9b3a0d9](https://github.com/omega-pcf/01-hilbert-polya/commit/9b3a0d908ec074cd43e61f34490788c86864aa82))
* update suggested citation in README to SIGMA preprint legend ([bed1c7c](https://github.com/omega-pcf/01-hilbert-polya/commit/bed1c7c1a7f895abf82d1aade6df87679e88f6a8))

## [2.0.5](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.4...v2.0.5) (2026-04-12)

## [2.0.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.3...v2.0.4) (2026-04-12)

### Refinements

* **bib:** finalize bibliographic integrity audit and metadata synchronization ([808cbeb](https://github.com/omega-pcf/01-hilbert-polya/commit/808cbeb1e8c343ee772f49c856e0179ae2208969))

### Chores

* **bib:** finalize bibliographic audit and refine metadata v2.0.3 ([9c11a00](https://github.com/omega-pcf/01-hilbert-polya/commit/9c11a00f3764bfca999d33298bba314968a65afa))

## [2.0.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.2...v2.0.3) (2026-04-12)

### Bug Fixes

* **bib:** update Grisales Herrera metadata for Zenodo DOI indexing ([3adece7](https://github.com/omega-pcf/01-hilbert-polya/commit/3adece7a7d306a54d54371138ddd1b3a96006ba2))

### Refinements

* **bib:** cite University of Tolima as institutional authority for Grisales Herrera ([6e283d6](https://github.com/omega-pcf/01-hilbert-polya/commit/6e283d6dcf0f10d97ff2233a0bd8ce400f737e61))
* **metadata:** standardize bibliographic integrity and migrate classical citations to manuscript text ([ffc8637](https://github.com/omega-pcf/01-hilbert-polya/commit/ffc8637c70291534609b7a27fbed4aa284ba7693))

## [2.0.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.1...v2.0.2) (2026-04-12)

### Refinements

* **lean:** synchronize formalization and audit tables ([13fb2bf](https://github.com/omega-pcf/01-hilbert-polya/commit/13fb2bf4e9b0a7d6c21f00517bbdf97d58f8de69))

## [2.0.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v2.0.0...v2.0.1) (2026-04-11)

### Documentation

* standardize PDF bookmarks with texorpdfstring for math in titles ([1dd48b8](https://github.com/omega-pcf/01-hilbert-polya/commit/1dd48b85d41a8d733d603fee2994efdadaf4eace))

## [2.0.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.9.5...v2.0.0) (2026-04-11)

### ⚠ BREAKING CHANGES

* Renamed Z20star to ZtwentyStar and no_diagonal_obstr to no_diagonal_tower to achieve 1:1 parity with manuscript \lean{} references. Updated hypercube scaffolding with rigorous combinatorial theorems. Verified full lake build.

### Refinements

* synchronize Lean identifiers with manuscript naming and harden hypercube logic ([f56bd14](https://github.com/omega-pcf/01-hilbert-polya/commit/f56bd1417c4ead1877b87916207b4e670c98f6c2))

## [1.9.5](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.9.4...v1.9.5) (2026-04-11)

## [1.9.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.9.3...v1.9.4) (2026-04-11)

### Bug Fixes

* **authorship:** correct author attribution for companion paper ([d44702e](https://github.com/omega-pcf/01-hilbert-polya/commit/d44702e430fd6b5be907248f3a225803158974c9))
* **citation:** eliminate 'others' from author lists in CSL ([71e7094](https://github.com/omega-pcf/01-hilbert-polya/commit/71e709415ec8cb6175e1abc6ec90dcf2d1dd1a2e))

## [1.9.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.9.2...v1.9.3) (2026-04-11)

### Documentation

* standardize terminology from Polya-Hilbert to Hilbert-Polya ([d621bc2](https://github.com/omega-pcf/01-hilbert-polya/commit/d621bc2f818dac18d95607cfa82357ebff315425))

## [1.9.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.9.1...v1.9.2) (2026-04-11)

### Bug Fixes

* **citation:** correct author metadata for SGA 4 ([788040f](https://github.com/omega-pcf/01-hilbert-polya/commit/788040f6953315e42a487b7cdf113c069bb02214))

## [1.9.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.9.0...v1.9.1) (2026-04-11)

### Styles

* **citation:** add type shim and synchronize dev dependencies ([d1278c8](https://github.com/omega-pcf/01-hilbert-polya/commit/d1278c8fa53c3ccb5f47a9ebc1da52c00b81598f))

### Refinements

* **citation:** modernize metadata pipeline with strict Zenodo schema compliance ([8b9ef07](https://github.com/omega-pcf/01-hilbert-polya/commit/8b9ef0717889601f26c2d7babc7672a7163372e0))

### Chores

* **scripts:** remove legacy and orphaned development scripts ([f8def53](https://github.com/omega-pcf/01-hilbert-polya/commit/f8def534927cc0d7e78dcac54944d689a1fced97))

## [1.9.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.8.0...v1.9.0) (2026-04-11)

### Features

* **citation:** synchronize metadata pipeline and fix sanitizer logic ([9e89af1](https://github.com/omega-pcf/01-hilbert-polya/commit/9e89af1f5c82e712e60ff56866a68ec72fdb5a0b))

### Bug Fixes

* **metadata:** remove LaTeX double dashes from plain-text metadata ([464b60f](https://github.com/omega-pcf/01-hilbert-polya/commit/464b60f321801cfcbe243a98d000f504de858a68))

### Chores

* **build:** stabilize typescript configuration and fix type errors ([c0035d1](https://github.com/omega-pcf/01-hilbert-polya/commit/c0035d16349edede24a84a74b0d2dc52cf2b9e96))
* **metadata:** stabilize bibliography pipeline and fix double-escaping ([37d293f](https://github.com/omega-pcf/01-hilbert-polya/commit/37d293f919ea26796ab637150f976ab18509eee8))
* **metadata:** standardize F1 symbol to mathbb blackboard bold in project title ([97f9b7a](https://github.com/omega-pcf/01-hilbert-polya/commit/97f9b7aa478b61d305fcba58aac0cb7165aad2e8))

## [1.8.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.6.1...v1.8.0) (2026-04-11)

### Features

* **citation:** overhaul metadata pipeline with robust architecture and schema validation ([8b0296c](https://github.com/omega-pcf/01-hilbert-polya/commit/8b0296c9e440f6f7bb7835905e051d3375c69331))

### Bug Fixes

* **release:** remove legacy zenodo script and update release hooks ([64d9f4e](https://github.com/omega-pcf/01-hilbert-polya/commit/64d9f4e53ae10933f6df287b094454fc42b4f493))

### Chores

* **build:** update release artifacts and checksums for v1.6.1 ([4fac1b3](https://github.com/omega-pcf/01-hilbert-polya/commit/4fac1b32c1a98170de78a6459f87ccfb31b882e1))

## [1.6.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.6.0...v1.6.1) (2026-04-10)

### Chores

* **metadata:** automate updated date with \today in ArticleDates ([23bc7ff](https://github.com/omega-pcf/01-hilbert-polya/commit/23bc7ff231e81216505337569163244cbf6d8126))
* **metadata:** correct original received date to November 15, 2025 in main.tex ([705db4b](https://github.com/omega-pcf/01-hilbert-polya/commit/705db4b9561e2f044ac005abb9428a7b5de15979))

### Build System

* synchronize manuscript pdf after metadata update ([a95c7b8](https://github.com/omega-pcf/01-hilbert-polya/commit/a95c7b8b392fa3c4b632c20ee9d4ab7134e9274c))

## [1.6.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.30...v1.6.0) (2026-04-10)

### Features

* integrate v11 bridge suggestions and coordinate spectral proof (using cref) ([26e8673](https://github.com/omega-pcf/01-hilbert-polya/commit/26e86738144970443867de116207e662d3dcaf27))

### Documentation

* add unified manuscript generator and refine Figure 8 caption in methods.tex ([ce113bb](https://github.com/omega-pcf/01-hilbert-polya/commit/ce113bbcea02ae7c6c32b725a8048e3b9be36547))

### Refinements

* **bib:** integrate verified odd-zeta DOI in companion paper references ([ffe5c34](https://github.com/omega-pcf/01-hilbert-polya/commit/ffe5c34dce95cccc0f6ed981d5d8e9be4efdc29f))
* cleanup code style and formatting across release tools ([3aee7ad](https://github.com/omega-pcf/01-hilbert-polya/commit/3aee7ad48b456ed69ca079757df98d49f7400548))
* **python:** unify environment and add verification scripts ([2d46307](https://github.com/omega-pcf/01-hilbert-polya/commit/2d46307cb9a692b0153dd4ae10e431df58ae21b7))

### Chores

* remove cffconvert and unify metadata sync in release pipeline ([29702a7](https://github.com/omega-pcf/01-hilbert-polya/commit/29702a72474c310e95c9563156a2dfa2de79017f))

### Build System

* add TOML support for release-it and fix peer dependencies ([4eef94d](https://github.com/omega-pcf/01-hilbert-polya/commit/4eef94d0c0ddcdbce5aab78b5f2ee8e3fec5e9f9))
* track pnpm-lock.yaml and update .gitignore ([993f1dc](https://github.com/omega-pcf/01-hilbert-polya/commit/993f1dcbe55a80c7bed952c80b4abe04c89befae))

## [1.5.30](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.29...v1.5.30) (2026-04-09)

### Bug Fixes

* restore missing Remark rmk:gauss-eisenstein-not-new in methods.tex. ([1e5fae5](https://github.com/omega-pcf/01-hilbert-polya/commit/1e5fae5cc80a6034ea02add0e604ba27f8bb1e02))

### Refinements

* relocate active figures to root images/ and prune redundant orphans ([14275ca](https://github.com/omega-pcf/01-hilbert-polya/commit/14275ca0cbbb0dc03cf15a2c67ed2fa73613b358))

### Chores

* update README, CITATION.cff, and package.json title/citation metadata for v1.5.29 ([bcb5cb2](https://github.com/omega-pcf/01-hilbert-polya/commit/bcb5cb2cf9043e1226596905f2d40c6d117e71ac))

## [1.5.29](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.28...v1.5.29) (2026-04-08)

### Bug Fixes

* technical audit corrections (non-circularity chain, ref upgrades, figure labels) ([9e18a94](https://github.com/omega-pcf/01-hilbert-polya/commit/9e18a945c52166715685c84d0444565d81024ab9))

### Refinements

* technical precision in captions and extension argument ([bb86567](https://github.com/omega-pcf/01-hilbert-polya/commit/bb865673161422e39fb0ae069970331962cd1b45))

## [1.5.28](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.27...v1.5.28) (2026-04-08)

## [1.5.27](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.26...v1.5.27) (2026-04-08)

## [1.5.26](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.25...v1.5.26) (2026-04-08)

### Bug Fixes

* remove remaining oort91 residues in favor of oort14 and arthur89 ([7f080a0](https://github.com/omega-pcf/01-hilbert-polya/commit/7f080a09cf6782c70f52666ef85074a3ed0d595f))

### Documentation

* final structural polish and SIGMA class compliance cleanup ([a074633](https://github.com/omega-pcf/01-hilbert-polya/commit/a0746330fd4bb071513dd5083663444b6bb31a8f))

### Refinements

* comprehensive historical and bibliographic synchronization ([cf2130e](https://github.com/omega-pcf/01-hilbert-polya/commit/cf2130e9df665f15cd7cfdd8cfd79ae269ef6c68))
* finalize historical narrative and bibliographic precision ([a3c5647](https://github.com/omega-pcf/01-hilbert-polya/commit/a3c5647bd7c100da5870d0c2830dafbed37cf969))
* optimize introduction and background structural flow ([db039f1](https://github.com/omega-pcf/01-hilbert-polya/commit/db039f12d19d747661052c1864cd64a72a274460))

## [1.5.25](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.23...v1.5.25) (2026-04-08)

### Styles

* set global line spacing to 1.5 ([5cc523e](https://github.com/omega-pcf/01-hilbert-polya/commit/5cc523e6e5742bd69c630b362c405af908349f7f))

### Documentation

* acknowledge PyPI in technical ecosystem ([72c87cd](https://github.com/omega-pcf/01-hilbert-polya/commit/72c87cd4352044f3a4e2571b7af48e4070a0a43a))

## [1.5.24](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.23...v1.5.24) (2026-04-08)

### Styles

* set global line spacing to 1.5 ([5cc523e](https://github.com/omega-pcf/01-hilbert-polya/commit/5cc523e6e5742bd69c630b362c405af908349f7f))

## [1.5.23](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.22...v1.5.23) (2026-04-08)

### Bug Fixes

* technical documentation and bibliographic integrity audit ([8fd108f](https://github.com/omega-pcf/01-hilbert-polya/commit/8fd108f9b247ef2687148b78eb444f560f218c85))

### Documentation

* update recommended citation and Zenodo DOI badges ([91dfcbb](https://github.com/omega-pcf/01-hilbert-polya/commit/91dfcbbca8595944e5b29a9a565334995ceb5fa6))

## [1.5.22](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.21...v1.5.22) (2026-04-07)

### Documentation

* **manuscript:** acknowledge GitHub (Microsoft) for open-source infrastructure ([7f99e22](https://github.com/omega-pcf/01-hilbert-polya/commit/7f99e2225db31e052ddefd6e7dc607d4657669d4))
* **manuscript:** recognize deterministic automation pipeline and npm ecosystem ([c985c6a](https://github.com/omega-pcf/01-hilbert-polya/commit/c985c6a51990aee691bfbacdbc9c21f52f1b494f))
* **manuscript:** recognize Linus Torvalds for Git in acknowledgments ([10216aa](https://github.com/omega-pcf/01-hilbert-polya/commit/10216aaea09fc3483d41af009b971ee5242e308e))
* **manuscript:** recognize Matilde Marcolli in acknowledgments ([bff31de](https://github.com/omega-pcf/01-hilbert-polya/commit/bff31de06509d5eb6ec434aec4da027d90ea43dd))
* **manuscript:** recognize uv ecosystem in reproducibility framework ([79d3c6d](https://github.com/omega-pcf/01-hilbert-polya/commit/79d3c6d75946fd171e0cb2f1d697a0b2ef9b2986))
* **manuscript:** refine GitHub acknowledgment phrasing ([1cf4dd1](https://github.com/omega-pcf/01-hilbert-polya/commit/1cf4dd1d5a71e4552d75463d79fba6253d552fd8))
* **manuscript:** refine Google Colab acknowledgment for reproducibility ([01c7c65](https://github.com/omega-pcf/01-hilbert-polya/commit/01c7c65264da9402c9541501221a618afc06f892))
* **manuscript:** refine Lean FRO acknowledgment and recognize Leonardo de Moura ([6e22fb9](https://github.com/omega-pcf/01-hilbert-polya/commit/6e22fb9cc0fc17320e52d3caa2f531083a05ff8b))

## [1.5.21](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.20...v1.5.21) (2026-04-07)

### Bug Fixes

* **manuscript:** redefine lean macro to allow automatic line breaks ([ea78af3](https://github.com/omega-pcf/01-hilbert-polya/commit/ea78af35f296f8d915aef512afe436d3305f5174))
* **manuscript:** update Grisales Herrera bib entry with verified Zenodo DOI ([7d8b761](https://github.com/omega-pcf/01-hilbert-polya/commit/7d8b761899fd2c42eaa5c9d98ddcaaa2b608b349))

### Documentation

* restore pentagonal geometry derivations and technical narrative ([ddc49b8](https://github.com/omega-pcf/01-hilbert-polya/commit/ddc49b8281b64190332630ecf4d56620965f2eaf))
* standardize formal Lean identifiers and remove manual escapes ([a33e5da](https://github.com/omega-pcf/01-hilbert-polya/commit/a33e5da682c2ba2ec2e5f8ce423990470aad8e76))

### Refinements

* finalize categorical formalism and non-circularity verification ([06600e2](https://github.com/omega-pcf/01-hilbert-polya/commit/06600e2e88ffcef635194bbde90047bd38c47cc7))

## [1.5.20](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.19...v1.5.20) (2026-04-07)

### Bug Fixes

* **docs:** remove remaining duplicate Eq prefixes in methods/categorical ([307c82a](https://github.com/omega-pcf/01-hilbert-polya/commit/307c82a95755e59884d6c4094204ec2a5beb8aad))

### Documentation

* add native lake instructions for Lean verification ([802f00a](https://github.com/omega-pcf/01-hilbert-polya/commit/802f00af1a187a6b97fd34a8e5972c0ee6c6ff9e))
* **readme:** resolve semantic repetition in verification headings ([7ebf5fc](https://github.com/omega-pcf/01-hilbert-polya/commit/7ebf5fca02a077f0a88de6023782354fd942dca5))

## [1.5.19](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.18...v1.5.19) (2026-04-07)

### Bug Fixes

* **docs:** remove duplicate Eq prefix in methods chapter ([4ef03cf](https://github.com/omega-pcf/01-hilbert-polya/commit/4ef03cfb0b6e05dc23a100bcae74ea498d5a776d))

### Documentation

* add installation instructions and improve README wording ([c4fd655](https://github.com/omega-pcf/01-hilbert-polya/commit/c4fd65524f75aadf8958a622066c9fcb49b986ff))
* correct historical publication years and citations for factual consistency ([d2b6d84](https://github.com/omega-pcf/01-hilbert-polya/commit/d2b6d84c833dcb3db6e366a09ea88b364530f6b4))
* remove 'cited in' phrase from Schubring citation ([0e541b4](https://github.com/omega-pcf/01-hilbert-polya/commit/0e541b4184ccbc66b6e4665160087828f266d27b))

## [1.5.18](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.14...v1.5.18) (2026-04-06)

### Documentation

* add CC-BY-4.0 LICENSE and update package.json ([993a389](https://github.com/omega-pcf/01-hilbert-polya/commit/993a3899b0f309e192d83225b69084bad7540194))

### Refinements

* standardized dynamic cross-referencing and academic bibliography ([f50f915](https://github.com/omega-pcf/01-hilbert-polya/commit/f50f9156706405ea8799c5a6b870812b707e58f6))

### Chores

* fix conventional changelog template overrides ([0547740](https://github.com/omega-pcf/01-hilbert-polya/commit/05477405296a1e01af3b595ec897e388da9eeba0))

## [](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.12...vnull) (2026-04-06)

### Refinements

* standardized dynamic cross-referencing and academic bibliography ([9edc012](https://github.com/omega-pcf/01-hilbert-polya/commit/9edc012c64d18bef3ea7dfc6811a089fbb4bc494))
* standardized dynamic cross-referencing system. Fixed missing hyperlinks and symbolic naming prefixes. ([2e2b352](https://github.com/omega-pcf/01-hilbert-polya/commit/2e2b352ba46b9bb79bed67200915c395eab5c923))

## [1.5.14](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.12...v1.5.14) (2026-04-06)

## [1.5.13](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.12...v1.5.13) (2026-04-06)

## [1.5.12](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.11...v1.5.12) (2026-04-06)

### Styles

* **bib:** normalize casing for Reed--Simon chapter entries ([aba9e98](https://github.com/omega-pcf/01-hilbert-polya/commit/aba9e98bcab97f762915d458a7584ef6c60bbabb))
* refine Lean 4 formalization terminology ([3a608e6](https://github.com/omega-pcf/01-hilbert-polya/commit/3a608e6d03a799508c1e5fc449be095ce619d624))
* streamline Lean 4 and Mathlib terminology in Discussion chapter ([b3f9392](https://github.com/omega-pcf/01-hilbert-polya/commit/b3f939241d83032823127478c9e50cd2ec3caa16))

### Chores

* **bib:** refine Tarski and Reed--Simon citation granularity ([e88ac4f](https://github.com/omega-pcf/01-hilbert-polya/commit/e88ac4f6d07f2fef4c0dd067b9ceb566533493cc))

## [1.5.11](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.10...v1.5.11) (2026-04-06)

### Bug Fixes

* **bib:** correct reference errors and improve metadata ([95cffd7](https://github.com/omega-pcf/01-hilbert-polya/commit/95cffd742c8c6eb288786aefac60aa68fde68885))

## [1.5.10](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.9...v1.5.10) (2026-04-06)

### Documentation

* cite monge1811geometrie in background chapter ([94fc662](https://github.com/omega-pcf/01-hilbert-polya/commit/94fc662cbcc2108ae1dbde267b76dcdeae481753))

### Refinements

* audit and synchronize bibliography with corrected keys and metadata ([88c1e82](https://github.com/omega-pcf/01-hilbert-polya/commit/88c1e828f2ecd507564c46b940f7a31db1260f40))
* update lopezpena09 to final published version in Mathematische Zeitschrift ([917041b](https://github.com/omega-pcf/01-hilbert-polya/commit/917041b48468e27cb35175bea439cf1201f7cadd))
* update maldacena97 with full 1999 IJTP publication metadata ([f66e471](https://github.com/omega-pcf/01-hilbert-polya/commit/f66e4719b7600768bfea48bff72b86276d61e74a))
* update oort14 to oort91 with correct Arithmetic Algebraic Geometry metadata ([8e83b23](https://github.com/omega-pcf/01-hilbert-polya/commit/8e83b234e831bb5b62de78956538ec4de867b515))
* update serre73 with complete 1973 Graduate Texts in Mathematics metadata ([a43de39](https://github.com/omega-pcf/01-hilbert-polya/commit/a43de392885de3aa683853dc5d2c63423a7616c2))
* update shankar94 with full 2nd edition Springer metadata ([44d9ecc](https://github.com/omega-pcf/01-hilbert-polya/commit/44d9ecc3d2fc78edd6e8cc9cfd70270d37a70618))
* update vinogradov58 to original 1947 Steklov Institute publication ([da1bbd6](https://github.com/omega-pcf/01-hilbert-polya/commit/da1bbd6f72b3664221f0e4615c5dfd298d0b2d3a))
* update vonneumann32 with full Springer metadata and add citations ([daa42c8](https://github.com/omega-pcf/01-hilbert-polya/commit/daa42c8477d62158aeb739ecce6c4b7959c08a0d))

### Chores

* **bib:** final precision fixes and structural cleanup ([50dba88](https://github.com/omega-pcf/01-hilbert-polya/commit/50dba8842bc5ef18a4fdc643687f0736c125d46d))

## [1.5.9](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.8...v1.5.9) (2026-04-06)

### Chores

* align changelog categories with academic terminology and define tagPrefix ([bf5b70e](https://github.com/omega-pcf/01-hilbert-polya/commit/bf5b70e5c24d2a36a51bc9da83a18921abeffa3c))
* cleanup stale placeholders and sync metadata ([2577570](https://github.com/omega-pcf/01-hilbert-polya/commit/257757000db0ff0b351938d75202278e8321b587))
* explicitly set repository host to fix broken changelog compare links ([0bc1975](https://github.com/omega-pcf/01-hilbert-polya/commit/0bc1975c52aaa4bf89d62215ba2e15233d3ff667))
* revert to v1.5.8 and apply spec-compliant changelog config ([52658b0](https://github.com/omega-pcf/01-hilbert-polya/commit/52658b0b876b5fe18654c193676acc4e169cf447))
* update project description and restore verified release tools ([b7c8147](https://github.com/omega-pcf/01-hilbert-polya/commit/b7c81478731043966f0d38da722536cbf180060a))
* use context block to fix broken changelog links as per release-it docs ([28aed95](https://github.com/omega-pcf/01-hilbert-polya/commit/28aed95f3a2c4626ac8ea1538a892768ffe5c5e3))

## [1.5.8](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.7...v1.5.8) (2026-04-06)

### Chores

* fix changelog generation and include more commit types in history 128747e


## [1.5.7](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.6...v1.5.7) (2026-04-06)

### Refinements

* Standardize PCF/ALG small-cap notation and refine categorical diagrams 8efc15c
* style: reset line spacing and refine technical content in methods and background d824270
* docs: refine manuscript introduction, background references, and disclosures 00905b2
* refactor: normalize terminology to 'noncommutative' for academic consistency 3a468c6
* docs: update Zenodo DOI badge in README 1f92898

## [1.5.6](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.5...v1.5.6) (2026-04-05)

### Styles

* add 1.5 line spacing and line numbers for preprint submission 29fadb6

## [1.5.5](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.4...v1.5.5) (2026-04-05)

### Releases

* finalize clean state and environment initialization a8542ac
* stabilize Zenodo metadata synchronization 4f1c1ec

## [1.5.4](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.3...v1.5.4) (2026-04-04)

### Chores

* resolve build failure by removing redundant theorem environments 5b11811
* synchronize repository with v11 manuscript version 46f8015
* docs: update architecture with metadata source of truth fadc30d

## [1.5.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.2...v1.5.3) (2026-04-04)

### Chores

* set CITATION.cff as source of truth for language and fix build logic priority d8c88a6
* change zenodo language to English (eng) and update build logic fallback b9f3e8c

## [1.5.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.1...v1.5.2) (2026-04-04)

### Build

* sync manuscript pdf and checksums after project rename 0f18e58

## [1.5.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.5.0...v1.5.1) (2026-04-04)

### Bug Fixes

* resolve Figure 2 caption blank line and hyperref header warnings 491af3c
* style: resolve final overfull hbox layout warnings 7e82ea3
* refactor: manuscript visuals and Lean 4 formalization consistency f648eaa

## [1.5.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.4.0...v1.5.0) (2026-04-04)

### Features

* Complete manuscript transcription and resolve LaTeX cross-reference/formatting issues 8e0244a
* integrate complete V10.md manuscript from lead author 3d02c96

### Bug Fixes

* add critical missing labels to resolve reference mismatches 97478fd
* add labels for circularity and phi-emergence 6d0c8c5
* add labels for data methodology, arithmetic arena, and basel-triangular 5d3b568
* add labels for logarithmic isomorphism and other sections a49d3bf
* add labels for modulus and internal-angle propositions 0cad62f
* add labels for orbit classification and mediator proposition 5457874
* add labels for verification sections and mediator theorem 502955b
* add missing \end{Observation} and content for obs:non-hermiticity 6d8392e
* add missing labels to Observation environments 4fca78f
* add missing section labels to methods and results 4bb130c
* add more missing section and observation labels fd939e7
* Corrects date and version inconsistencies d6820aa
* Corrects typographical errors ea332ce
* replace \phi with \varphi for golden ratio notation 773e4b4
* resolve critical LaTeX errors 2ddf98f
* resolve LaTeX syntax and reference issues 436ce1c

## [1.4.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.3.2...v1.4.0) (2025-12-02)

### Features

* generate .zenodo.json from CITATION.cff using cffconvert 040c176

## [1.3.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.3.0...v1.3.2) (2025-12-02)

### Bug Fixes

* Compilación LaTeX completa con múltiples pasos (pdflatex-biber-pdflatex-pdflatex) a838754

## [1.3.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.2.2...v1.3.0) (2025-12-02)

### Features

* Agregar sección 'El Dilema Fundamental' y corregir notación acoplamiento 3cd0e6b
* Sistema completo de generación de figuras y todas las imágenes d5ae551

## [1.2.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.2.1...v1.2.2) (2025-11-18)

### Bug Fixes

* **release:** use automatic changelog from plugin instead of reading full file 6a48680

## [1.2.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.2.0...v1.2.1) (2025-11-18)

## [1.2.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.1.3...v1.2.0) (2025-11-18)

### Features

* **release:** add dotenv-cli to load GITHUB_TOKEN from .env f52be09

## [1.1.3](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.1.2...v1.1.3) (2025-11-18)

### Bug Fixes

* **release:** remove redundant GitHub Action and use shell string for release notes 5fd2f0f

## [1.1.2](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.1.1...v1.1.2) (2025-11-18)

### Bug Fixes

* **release:** move build to after:bump hook with version template f6263e1

## [1.1.1](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.1.0...v1.1.1) (2025-11-18)

### Bug Fixes

* **release:** enable addUntrackedFiles to include generated PDF and checksums 64102c5

## [1.1.0](https://github.com/omega-pcf/01-hilbert-polya/compare/v1.0.5...v1.1.0) (2025-11-18)

### Features

* **release:** migrate to TypeScript config with conventional changelog 3a7f1b6
