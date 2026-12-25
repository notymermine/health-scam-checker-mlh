import type { CheckFinding } from '../shared/contract.js';
import type { ClaimStructure, Study, StudyExtraction, Dimension } from './types.js';
export interface DimensionResult {
    status: 'match' | 'mismatch' | 'unknown';
    reason: string;
}
export interface StudyMatch {
    studyId: string;
    dimensions: Record<Dimension, DimensionResult>;
    conclusion: 'supporting' | 'contradictory' | 'not_supporting' | 'unknown';
    reasons: string[];
}
export declare function matchClaimToStudy(claim: ClaimStructure, study: Study, extraction: StudyExtraction): StudyMatch;
export declare function assessClinicalEvidence(claim: ClaimStructure, studies: Study[], extractions: Record<string, StudyExtraction>, retrievalLimitations?: string[]): {
    finding: CheckFinding;
    matches: StudyMatch[];
};
