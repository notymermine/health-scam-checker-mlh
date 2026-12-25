import { transparentLimitations } from './transparency.js';
import type { EvidenceReference } from '../shared/contract.js';
import { sourceContains } from './types.js';
import type { Study } from './types.js';

export const GARG_BASIS = {
  citation: 'Garg AX, Adhikari NK, McDonald H, Rosas-Arellano MP, Devereaux PJ, Beyene J, Sam J, Haynes RB. Effects of computerized clinical decision support systems on practitioner performance and patient outcomes: a systematic review. JAMA. 2005;293(10):1223-1238.',
  sourceId: 'PMID:15755945', sourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/15755945/',
  doi: '10.1001/jama.293.10.1223', doiUrl: 'https://doi.org/10.1001/jama.293.10.1223',
  methodsPages: '1224-1225'
} as const;
// Category labels paraphrase the five rules in the paper's Data Abstraction section.
// Missing retrieved text is NOT evidence that the full study failed to report a method.
export const gargCriteria = {
  treatment_allocation: { random: 2, quasi_random: 1, selected_concurrent_controls: 0 },
  unit_of_allocation: { practice_or_other_cluster: 2, physician: 1, patient: 0 },
  baseline_differences: { absent_or_statistically_adjusted: 2, present_unadjusted: 1, not_reported: 0 },
  outcome_objectivity: { objective_or_blinded_subjective: 2, unblinded_subjective_clearly_defined: 1, unblinded_subjective_poorly_defined: 0 },
  completeness_of_follow_up: { above_90_percent: 2, from_80_through_90_percent: 1, below_80_percent_or_not_described: 0 }
} as const;
export type GargCriterion = keyof typeof gargCriteria;
interface ReviewEvidence { reason: string; evidence: EvidenceReference[] }
export type GargJudgments = { [K in GargCriterion]?: ReviewEvidence & { judgment: keyof typeof gargCriteria[K] | 'unknown' } };
export const reportingItems = ['clustering_adjustment', 'power_calculation'] as const;
export interface ReportingEvidence extends ReviewEvidence { judgment: 'reported' | 'not_reported' | 'unknown' }
export const biasDomains = ['selection', 'performance', 'detection', 'attrition', 'selective_reporting', 'confounding'] as const;
export interface BiasEvidence extends ReviewEvidence { judgment: 'low' | 'high' | 'unclear' }
export interface QualityInput {
  criteria?: GargJudgments;
  reporting?: Partial<Record<typeof reportingItems[number], ReportingEvidence>>;
  riskOfBias?: Partial<Record<typeof biasDomains[number], BiasEvidence>>;
  interventionContext?: ReviewEvidence & { judgment: 'cdss' | 'other' | 'unknown' };
}

export function evaluateGarg(study: Study, input: QualityInput = {}) {
  const applicable = ['rct', 'cluster_rct', 'prospective_controlled_trial'].includes(study.design);
  if (!applicable) return {
    status: 'not_applicable' as const, basis: GARG_BASIS,
    scope: 'Only prospective controlled trials are covered; no review-level or observational extension.',
    studyQuality: { criteria: [], totalScore: null, maximumScore: 10 },
    reportingQuality: [], riskOfBias: [],
    limitations: transparentLimitations(['Systematic reviews, meta-analyses, uncontrolled/unspecified observational studies and nonclinical, case, narrative, registry or unknown designs are outside this instrument.'], { inputs: ['study design'], missing: ['applicable prospective controlled trial design'], basis: 'Garg 2005 trial instrument is not applicable to this study design.' })
  };
  const valid = (item: ReviewEvidence | undefined): boolean => Boolean(item?.reason.trim() && item.evidence.length && item.evidence.every(ref => sourceContains(study, ref)));
  const criteria = (Object.keys(gargCriteria) as GargCriterion[]).map(criterion => {
    const item = input.criteria?.[criterion];
    const rubric: Readonly<Record<string, 0 | 1 | 2>> = gargCriteria[criterion];
    if (item && valid(item) && item.judgment === 'unknown') return { criterion, ...item, score: null };
    if (item && valid(item) && Object.hasOwn(rubric, item.judgment)) return {
      criterion, judgment: item.judgment, score: rubric[item.judgment]!, reason: item.reason, evidence: item.evidence
    };
    return { criterion, judgment: 'unknown' as const, score: null,
      reason: 'No valid source-backed reviewer category supplied; missing material is not a zero score.', evidence: [] as EvidenceReference[] };
  });
  const allocation = criteria.find(c => c.criterion === 'unit_of_allocation');
  const reportingQuality = reportingItems.map(criterion => {
    if (criterion === 'clustering_adjustment' && study.design !== 'cluster_rct' && allocation?.judgment === 'patient') return {
      criterion, judgment: 'not_applicable', reason: 'Reviewer establishes individual-patient allocation, not cluster allocation.', evidence: allocation.evidence
    };
    const item = input.reporting?.[criterion];
    if (item && valid(item) && ['reported', 'not_reported', 'unknown'].includes(item.judgment)) return { criterion, ...item };
    return { criterion, judgment: 'unknown', reason: 'Reporting not established from available source material; cluster applicability may also be unknown.', evidence: [] as EvidenceReference[] };
  });
  const riskOfBias = biasDomains.map(domain => {
    const item = input.riskOfBias?.[domain];
    return { domain, ...(item && valid(item) && ['low', 'high', 'unclear'].includes(item.judgment) ? item : {
      judgment: 'unclear' as const, reason: 'Risk of bias not established from available material.', evidence: [] as EvidenceReference[]
    }) };
  });
  const context = input.interventionContext;
  const contextKnown = context && valid(context) && ['cdss', 'other'].includes(context.judgment);
  return {
    status: 'evaluated' as const, basis: GARG_BASIS,
    scope: 'Garg 2005 CDSS prospective-controlled-trial instrument. Applying it to other intervention studies is an adaptation that callers must treat with uncertainty.',
    adaptation: contextKnown && context.judgment === 'cdss' ? 'original_cdss_context' as const : contextKnown ? 'other_intervention_adaptation' as const : 'context_unknown' as const,
    studyQuality: { criteria, totalScore: criteria.every(c => c.score !== null) ? criteria.reduce((sum, c) => sum + c.score!, 0) : null, maximumScore: 10 },
    reportingQuality, riskOfBias,
    limitations: transparentLimitations(['The five-item methods score, reporting quality and risk-of-bias judgments are separate outputs; none is a probability of scientific truth.',
      'Clustering adjustment and power calculation are reported separately and never added to the 10-point score.',
      'A zero for nonreporting requires reviewer evidence of nonreporting in the assessed study; a missing abstract/full text remains unknown.',
      ...(!contextKnown || context.judgment !== 'cdss' ? ['CDSS context not established or intervention differs; applicability of this adaptation is uncertain.'] : []),
      ...(!study.fullText ? ['Full text unavailable; unobserved methods remain unknown.'] : []),
      'Reviewer appraisal is required; the score cannot override a known bias or safety concern.'], { inputs: ['study metadata', ...(study.abstract ? ['retrieved abstract'] : []), ...(study.fullText ? ['retrieved full text'] : []), ...(Object.keys(input).length ? ['supplied reviewer judgments'] : [])], missing: criteria.filter(c => c.score === null).map(c => c.criterion), basis: 'Five separate Garg 2005 methods criteria; reporting and bias remain separate; incomplete criteria prevent a numeric total.' })
  };
}
