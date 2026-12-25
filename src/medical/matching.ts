import { transparentFinding } from './transparency.js';
import type { CheckFinding } from '../shared/contract.js';
import { dimensions, sourceContains, deduplicateStudies, hasEvidence } from './types.js';
import type { ClaimStructure, Study, StudyExtraction, Dimension } from './types.js';
export interface DimensionResult { status: 'match' | 'mismatch' | 'unknown'; reason: string }
export interface StudyMatch {
  studyId: string;
  dimensions: Record<Dimension, DimensionResult>;
  conclusion: 'supporting' | 'contradictory' | 'not_supporting' | 'unknown';
  reasons: string[];
}
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const eligible = new Set(['rct', 'cluster_rct', 'prospective_controlled_trial', 'observational', 'systematic_review', 'meta_analysis']);
export function matchClaimToStudy(claim: ClaimStructure, study: Study, extraction: StudyExtraction): StudyMatch {
  const results = {} as Record<Dimension, DimensionResult>;
  for (const dimension of dimensions) {
    const expected = claim[dimension]?.trim(); const actual = extraction.dimensions[dimension];
    if (!expected || !actual?.value.trim() || (!sourceContains(study, actual.evidence) || !normalize(actual.evidence.excerpt!).includes(normalize(actual.value)))) {
      results[dimension] = { status: 'unknown', reason: 'Claim or source-backed study dimension unavailable.' }; continue;
    }
    if (dimension === 'dose' && (!/^\d/.test(expected) || !/^\d/.test(actual.value) || /unclear|unspecified|unknown|varies|as needed/i.test(expected + actual.value))) {
      results[dimension] = { status: 'unknown', reason: 'Dose is unclear; require quantity, unit, route, frequency and duration.' }; continue;
    }
    if (dimension === 'dose' && ![expected, actual.value].every(v => /\b(mg|mcg|g|iu|ml)\b/i.test(v) && /\b(oral|topical|intravenous|inhaled|subcutaneous)\b/i.test(v) && /\b(daily|weekly|twice|once|every|per day)\b/i.test(v) && /\b\d+\s*(days?|weeks?|months?|years?)\b/i.test(v))) {
      results[dimension] = { status: 'unknown', reason: 'Dose lacks quantity, units, route, frequency or duration.' }; continue;
    }
    const same = normalize(expected) === normalize(actual.value);
    results[dimension] = { status: same ? 'match' : 'mismatch', reason: same ? 'Curated dimension values agree.' : `Claim: ${expected}; study: ${actual.value}. No equivalence assumed.` };
  }
  const reasons: string[] = [];
  let conclusion: StudyMatch['conclusion'] = 'unknown';
  if (!eligible.has(study.design)) { conclusion = 'not_supporting'; reasons.push('Design cannot establish support for this clinical claim in this module.'); }
  else if (dimensions.some(d => results[d].status === 'mismatch')) { conclusion = 'not_supporting'; reasons.push('At least one study dimension differs from the advertised claim.'); }
  else if (dimensions.some(d => results[d].status === 'unknown')) reasons.push('Unknown dimensions prevent a supporting classification.');
  else if (!extraction.result || !sourceContains(study, extraction.result.evidence) ||
    ![study.abstract, study.fullText].some(text => text?.includes(extraction.result!.evidence.excerpt!))) reasons.push('Source-backed observed result unavailable.');
  else {
    const { direction, evidence } = extraction.result;
    // Restrict cues to the outcome's own clause and a recognized negative predicate.
    // This deliberately does not resolve pronouns or inherit subjects across clauses.
    const outcome = normalize(claim.outcome!).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const negativeVerb = "(?:(?:did|does|do|was|were|is|has|have) not|didn't|doesn't|wasn't|weren't|not|failed to) (?:significantly |statistically significantly )?(?:improv(?:e|ed|ing)|benefit(?:ed)?|enhanc(?:e|ed)|increas(?:e|ed)|reduc(?:e|ed)|affect(?:ed)?|associat(?:e|ed)|differ(?:ed)?)\\b";
    const negativeNoun = '(?:no|without) (?:(?:statistically )?significant )?(?:improvement|benefit|effect|difference)';
    // Only explicit linking/reporting predicates may connect an outcome to a negative noun.
    // Never scan arbitrary intervening words: they can introduce unrelated adverse effects.
    const negativeReport = `(?:show(?:ed|s)?|demonstrat(?:e|ed|es)|exhibit(?:ed|s)?|had|has|have) ${negativeNoun}\\b`;
    const afterOutcome = new RegExp(`\\b${outcome}\\b\\s+(?:(?:was|were|is|has|have) )?(?:${negativeVerb}|${negativeReport})`, 'i');
    const beforeOutcome = new RegExp(`\\b(?:${negativeVerb}|${negativeNoun})(?: (?:in|on|for|to|with|of|the|a|an)){0,3} ${outcome}\\b`, 'i');
    const negated = normalize(evidence.excerpt!).split(/[.!?,;]|\b(?:and|but|or|nor|yet|so)\b/).some(clause =>
      afterOutcome.test(clause.trim()) || beforeOutcome.test(clause.trim()));
    conclusion = direction === 'unknown' ? 'unknown' : negated || direction === 'no_benefit' || direction === 'harm' ? 'contradictory' : direction === 'benefit' ? 'supporting' : 'unknown';
    reasons.push(conclusion === 'supporting' ? 'All dimensions agree and a benefit is reported; this is not a certainty or causality assessment.' : 'Observed result does not establish the advertised benefit.');
  }
  return { studyId: study.id, dimensions: results, conclusion, reasons };
}
export function assessClinicalEvidence(claim: ClaimStructure, studies: Study[], extractions: Record<string, StudyExtraction>, retrievalLimitations: string[] = []): { finding: CheckFinding; matches: StudyMatch[] } {
  const unique = deduplicateStudies(studies);
  const matches = unique.map(s => matchClaimToStudy(claim, s, extractions[s.id] ?? { dimensions: {} }));
  const contradictory = matches.some(m => m.conclusion === 'contradictory');
  return {
    matches,
    finding: transparentFinding({
      status: contradictory ? 'concern' : 'insufficient_evidence',
      summary: contradictory ? 'A dimension-matched study reports a result contradicting the advertised benefit.' : 'Retrieved evidence does not establish a reliable clinical conclusion; matched reports require critical appraisal.',
      evidence: unique.map(s => s.reference).filter(hasEvidence),
      limitations: [...retrievalLimitations, ...unique.flatMap(s => s.limitations),
        ...(!unique.every(s => hasEvidence(s.reference)) ? ['Incomplete source references excluded from finding evidence.'] : []), 'Matching uses curated source-backed dimensions; it is not automatic semantic extraction or evidence synthesis.', 'No retrieved studies does not mean none exist. This finding is not an accusation of fraud.']
    }, { inputs: ['structured claim', `${unique.length} retrieved study records`, ...(Object.keys(extractions).length ? ['provided curated extractions'] : [])], missing: [...dimensions.filter(d => !claim[d]).map(d => `Claim ${d} unspecified.`), ...unique.filter(s => !extractions[s.id]).map(() => 'Study extraction unavailable.'), ...retrievalLimitations, ...matches.flatMap(m => m.reasons.filter(r => /unknown|unavailable/i.test(r))), ...(!unique.length ? ['No study records available.'] : [])], basis: 'Compare all six curated claim dimensions and clause-local observed-result direction; a contradictory matched result yields concern, never automatic efficacy verification.' })
  };
}
