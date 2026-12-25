# Drug-claim evidence and clinical-trial methodology

The product has exactly three checks: **maker/producer credibility**, **complaints/recalls**, and **clinical-trial methodology appraisal**. This module implements the third check only; the first two remain outside this change. It retrieves public literature/registry material, matches a structured drug claim to curated study excerpts, and supports reviewer-led appraisal of trial methods. It produces no purchase recommendation, individual treatment assessment, or personalized context.

Public entry point: `src/medical/index.ts` (compiled `dist/medical/index.js`). The shared `CheckFinding`/`ScanResult` contract in `src/shared/contract.ts` is unchanged. No runtime dependencies; Node 22 ESM. TypeScript and Node type definitions are development dependencies only.

## Build and verification

```sh
npm ci
npm test
npx --no-install tsc -p tsconfig.json --strict --noEmit
```

`npm test` builds strict TypeScript and runs `node --test test/*.test.mjs`. The prebuild script cleans only `dist/medical` so removed medical exports cannot survive as stale compiled modules. Tests use hash-bound local API-shape fixtures, injected transports and loopback test services; they do not request live remote sources. The XML reader does not resolve external DTDs/entities, and handles nested abstract tags, multiple sections, numeric entities and CDATA; it is not a general validating XML implementation. No clinical validation has been performed.

## Integration into the clinical-trial check

Use server-side execution and provide a structured claim plus reviewer-curated, source-backed study extractions. Retrieval alone does not supply the curation needed for appraisal.

```ts
import { retrievePubMed, retrieveClinicalTrials, assessClinicalEvidence, evaluateGarg } from '../medical/index.js';
const pubmed = await retrievePubMed(query);
const registry = await retrieveClinicalTrials(query);
const studies = [...pubmed.studies, ...registry.studies];
const clinical = assessClinicalEvidence(claim, studies, extractions,
  [...pubmed.limitations, ...registry.limitations]);
scan.clinicalEvidenceCheck = clinical.finding;
const appraisals = studies.map(study => evaluateGarg(study, reviewerInputs[study.id]));
// Display evidence quotations/URLs, methodology judgments and all limitations.
```

Missing sources, dimensions or reviewer evidence remain unknown; missing methods never silently receive zero points. Preserve a contradictory result even when positive reports also exist. `insufficient_evidence` is not an accusation of fraud, and a matched supporting report does not establish efficacy or justify buying a product. Source references, original retrieval times, excerpts and limitations must remain visible. Registry pagination uses `nextPageToken`/`pageToken`; PubMed is capped at 100 records per request. Absence of retrieved records is not evidence that no studies exist.

## Structured matching

`ClaimStructure` has population, intervention, comparator, outcome, formulation and dose. Missing dimensions are `unknown`, never inferred as matches. Extraction is a reviewer/curation boundary, not an automatic ingredient keyword classifier. Every study dimension must include a value appearing in a real quoted passage, with the same source ID and URL as the study. Passages must be present in the retrieved title, abstract or full text. Observed results must come from the abstract or full text, not the title. Direction is supplied explicitly as benefit/no_benefit/harm/unknown; the negation guard splits excerpts at sentence boundaries, commas, semicolons and common coordinating conjunctions. A negative predicate must govern an explicit outcome reference in the same clause; unrelated adverse-effect negation does not contradict a curated benefit. Unknown curated directions remain unknown even when a cue is present.

All six values must match after case/whitespace normalization. Dose requires quantity, unit, route, frequency and duration, for example `10 mg oral daily for 4 weeks`. Unsupported equivalences, translations, synonyms, dose conversions, endpoint proxies, and ambiguous or incomplete regimens remain unknown or mismatch; there is no semantic equivalence model. Populate fields from appropriate passages, not from a background sentence citing an ingredient. Matching does not replace review of methods or distinguish every linguistic negation; direction and dimension curation require human validation. Negation guards are English-only.

Only RCT (including cluster RCT), prospective controlled trial, observational, systematic review and meta-analysis designs are eligible for a dimension-matched supporting report. Other designs never establish clinical support here. PubMed publication types are conservative; animal-only MeSH indexing overrides an RCT type, but missing or mixed indexing still needs human design review. Deduplication uses source IDs and case-normalized DOIs; it retains the first record and does not merge reports of the same trial or discover missing DOIs. Pass the richest record first.

A matched positive report is not a clinical efficacy conclusion. `assessClinicalEvidence` conservatively returns `insufficient_evidence` unless a matched contradictory result warrants `concern`. There is no majority vote, evidence certainty probability, or automatic `verified` efficacy label. A null result classified as contradictory does not prove zero effect. PubMed EFetch retrieves abstracts, not full text; missing full text is explicitly unknown. Optional full text must be obtained legally and retain the same verifiable study source identity.

## Garg 2005 trial quality, reporting quality and bias

Project instrument: Garg AX, Adhikari NK, McDonald H, Rosas-Arellano MP, Devereaux PJ, Beyene J, Sam J, Haynes RB. **Effects of computerized clinical decision support systems on practitioner performance and patient outcomes: a systematic review.** JAMA. 2005;293(10):1223–1238. [doi:10.1001/jama.293.10.1223](https://doi.org/10.1001/jama.293.10.1223), [PMID 15755945](https://pubmed.ncbi.nlm.nih.gov/15755945/). The five-item scale is described on pages 1224–1225, under Data Abstraction. Citation constants are methodology metadata, not retrieved evidence about a study.

The score mappings paraphrase that paper:

| Item | 2 points | 1 point | 0 points |
| --- | --- | --- | --- |
| Treatment allocation | Random | Quasi-random | Selected concurrent controls |
| Allocation unit | Practice/other cluster | Physician | Patient |
| Baseline differences | Absent or adjusted statistically | Present, unadjusted | Baseline not reported |
| Outcome objectivity | Objective or blinded subjective assessment | Unblinded subjective, clear assessment criteria | Unblinded subjective, poorly defined criteria |
| Follow-up, appropriate analysis unit | >90% | 80–90%, inclusive | <80% or undescribed |

`evaluateGarg(study, input)` accepts reviewer-selected categories in `input.criteria`, keyed by `gargCriteria`. Each category requires a reason and study-source excerpts. The evaluator maps these categories to 0/1/2; it does not infer methods from text. `studyQuality.criteria` returns each judgment, score, reason and evidence. `studyQuality.totalScore` is the sum only when all five scores are known; otherwise it is `null`. Missing retrieved material never silently becomes zero. A reviewer asserting nonreporting must have assessed the relevant study material; a missing abstract or unavailable full text does not establish nonreporting.

Scope is prospective controlled trials: `rct`, `cluster_rct`, or a reviewer-established `prospective_controlled_trial` (including nonrandomized trials with contemporaneous controls). The last two design labels are now available in `StudyDesign`; retrieval metadata alone does not automatically establish them. Systematic reviews, meta-analyses, uncontrolled/unspecified observational designs, in vitro, animal, case report, narrative review, registry and unknown designs return `not_applicable`, with no scored items or numeric total. There is no generic primary-study extension or review-level rubric. The CJASN 2008 article retained in retrieval fixtures is unrelated to the project instrument.

This instrument was used for CDSS trials. **Applying it to other intervention studies is an adaptation that callers must treat with uncertainty**, particularly its allocation-unit rule about clinician contamination. Reviewers may provide source-backed `interventionContext` (`cdss`, `other`, `unknown`); the result marks the original context, an adaptation, or unknown context. Unknown context never implies validated applicability.

`reportingQuality` contains only the separate unscored `clustering_adjustment` and `power_calculation` items, with reviewer-supplied reported/not_reported/unknown judgments and evidence. For established individual-patient allocation, clustering adjustment is `not_applicable`; without allocation evidence it remains unknown. Cluster trials require review of whether analysis uses the cluster unit or otherwise accounts for clustering. Power reporting concerns a prespecified between-group difference on a specific outcome. Neither reporting item adds points to the 10-point score.

`riskOfBias` remains separate, with reviewer-supplied low/high/unclear domain judgments. These are prompts for design-aware appraisal, not an implementation of RoB 2 or ROBINS-I. The five-item methods score must not be relabeled a reporting score, merged with these outputs, converted into a probability of scientific truth, or used to override a known bias or safety concern.

```ts
// ref must quote the study under review, with its real source ID, URL and retrieval time.
const appraisal = evaluateGarg(study, {
  criteria: {
    treatment_allocation: {
      judgment: 'random', reason: 'Reviewer confirms random allocation.', evidence: [ref],
    },
  },
  reporting: {
    power_calculation: {
      judgment: 'reported', reason: 'Prespecified outcome difference used for sample size.',
      evidence: [powerRef],
    },
  },
});
// Four unresolved criteria => appraisal.studyQuality.totalScore === null.
```


## Transport policy

`http.ts` is the common GET transport for PubMed and ClinicalTrials.gov. Remote requests require HTTPS and the configured source's fixed origin. URL credentials, fragments, cross-source endpoints, redirects and global TLS-verification bypasses are rejected. Cookies/ambient credentials are omitted. Optional bearer configuration is bound to one source and exact origin; no credential environment variables are read or reused automatically. Responses and transport errors are never copied into audit records or error text.

A generic `local-evidence` source is available only with explicit `transportPolicy.localDev` configuration and a literal `127.0.0.1`/`::1` origin. Local HTTPS requires an operator-supplied CA bundle, with hostname/certificate verification retained. Plain HTTP additionally requires `allowHttp: true`. This supports isolated local evidence test services, not a record connector:

```ts
const get = transport({ transportPolicy: {
  localDev: { origin: 'https://127.0.0.1:9400', caBundle: '/operator/trusted-ca.pem' },
} }, 'local-evidence');
```

Injected transports are trusted application code and must preserve TLS and credential isolation. Public literature clients sanitize request failures and retain retrieval limitations; there are no automatic retries. Applications must respect provider rate limits, caching policy and Retry-After.

## Fixture provenance

`test/fixtures/provenance.json` explicitly marks each retained file as `synthetic_test`, names its public API-shape source and stores its SHA-256. `loadEvidenceFixture` requires the top-level and per-file markers, a manifest creation timestamp, a source-specific HTTPS origin and the matching content hash before returning text. It rejects unregistered filenames and traversal. The creation timestamp describes the manifest, not an external retrieval. All disk-backed retrieval tests use this loader.

These are handcrafted test responses, not recordings or evidence for application results. The PubMed fixture reuses an actual identifier/title with its abstract deliberately absent; the trial registry data are synthetic. Inline synthetic study text separately tests result matching and appraisal logic. Repository review is the trust boundary: an unsigned hash manifest detects drift against reviewed metadata, not a malicious author who changes both files and hashes. Removed feature fixtures and recorders are not part of this module.

## Audit minimization

`createAuditLog` records exactly six fields: `event_type`, UTC `timestamp`, random rotating `session_ref`, `resource_class`, `outcome` and `host_class`. Its input accepts only the three class/outcome fields; extra keys or arguments throw. Runtime enum checks reject arbitrary strings. Transport access and fixture loading emit fixed metadata only: no response bodies, names, identifying record fields, resource IDs, URLs/query strings, tokens or fixture text.

Storage is **in-process memory with no authentication layer**, external sink or log-export service. Defaults are five-minute retention, one-minute reference rotation and 256-event capacity; retention is configurable up to one hour. Reads/writes prune expired events; an unreferenced periodic timer cleans up with up to one-second granularity. Capacity eviction and explicit disposal remove events too. Restrict process/debug access. **Metadata may still re-identify through timestamps and access patterns**; minimization does not establish anonymity.

## Finding transparency

Every medical `CheckFinding` starts `limitations[]` with five entries: intended use, intended user, inputs used, missing/unresolved inputs, and a plain-language basis. Appraisal outputs use the same leading header in `limitations[]`. Intended use is research/education, not medical advice or a safety clearance; intended users are researchers and reviewers evaluating public claims and trial methods. The header does not change the shared contract or replace detailed evidence/uncertainty. No certification is claimed. See [compliance.md](compliance.md) for the implemented scope and engineering limits.
