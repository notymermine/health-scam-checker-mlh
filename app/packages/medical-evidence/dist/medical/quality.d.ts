import type { EvidenceReference } from '../shared/contract.js';
import type { Study } from './types.js';
export declare const GARG_BASIS: {
    readonly citation: "Garg AX, Adhikari NK, McDonald H, Rosas-Arellano MP, Devereaux PJ, Beyene J, Sam J, Haynes RB. Effects of computerized clinical decision support systems on practitioner performance and patient outcomes: a systematic review. JAMA. 2005;293(10):1223-1238.";
    readonly sourceId: "PMID:15755945";
    readonly sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/15755945/";
    readonly doi: "10.1001/jama.293.10.1223";
    readonly doiUrl: "https://doi.org/10.1001/jama.293.10.1223";
    readonly methodsPages: "1224-1225";
};
export declare const gargCriteria: {
    readonly treatment_allocation: {
        readonly random: 2;
        readonly quasi_random: 1;
        readonly selected_concurrent_controls: 0;
    };
    readonly unit_of_allocation: {
        readonly practice_or_other_cluster: 2;
        readonly physician: 1;
        readonly patient: 0;
    };
    readonly baseline_differences: {
        readonly absent_or_statistically_adjusted: 2;
        readonly present_unadjusted: 1;
        readonly not_reported: 0;
    };
    readonly outcome_objectivity: {
        readonly objective_or_blinded_subjective: 2;
        readonly unblinded_subjective_clearly_defined: 1;
        readonly unblinded_subjective_poorly_defined: 0;
    };
    readonly completeness_of_follow_up: {
        readonly above_90_percent: 2;
        readonly from_80_through_90_percent: 1;
        readonly below_80_percent_or_not_described: 0;
    };
};
export type GargCriterion = keyof typeof gargCriteria;
interface ReviewEvidence {
    reason: string;
    evidence: EvidenceReference[];
}
export type GargJudgments = {
    [K in GargCriterion]?: ReviewEvidence & {
        judgment: keyof typeof gargCriteria[K] | 'unknown';
    };
};
export declare const reportingItems: readonly ["clustering_adjustment", "power_calculation"];
export interface ReportingEvidence extends ReviewEvidence {
    judgment: 'reported' | 'not_reported' | 'unknown';
}
export declare const biasDomains: readonly ["selection", "performance", "detection", "attrition", "selective_reporting", "confounding"];
export interface BiasEvidence extends ReviewEvidence {
    judgment: 'low' | 'high' | 'unclear';
}
export interface QualityInput {
    criteria?: GargJudgments;
    reporting?: Partial<Record<typeof reportingItems[number], ReportingEvidence>>;
    riskOfBias?: Partial<Record<typeof biasDomains[number], BiasEvidence>>;
    interventionContext?: ReviewEvidence & {
        judgment: 'cdss' | 'other' | 'unknown';
    };
}
export declare function evaluateGarg(study: Study, input?: QualityInput): {
    status: "not_applicable";
    basis: {
        readonly citation: "Garg AX, Adhikari NK, McDonald H, Rosas-Arellano MP, Devereaux PJ, Beyene J, Sam J, Haynes RB. Effects of computerized clinical decision support systems on practitioner performance and patient outcomes: a systematic review. JAMA. 2005;293(10):1223-1238.";
        readonly sourceId: "PMID:15755945";
        readonly sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/15755945/";
        readonly doi: "10.1001/jama.293.10.1223";
        readonly doiUrl: "https://doi.org/10.1001/jama.293.10.1223";
        readonly methodsPages: "1224-1225";
    };
    scope: string;
    studyQuality: {
        criteria: never[];
        totalScore: null;
        maximumScore: number;
    };
    reportingQuality: never[];
    riskOfBias: never[];
    limitations: string[];
    adaptation?: never;
} | {
    status: "evaluated";
    basis: {
        readonly citation: "Garg AX, Adhikari NK, McDonald H, Rosas-Arellano MP, Devereaux PJ, Beyene J, Sam J, Haynes RB. Effects of computerized clinical decision support systems on practitioner performance and patient outcomes: a systematic review. JAMA. 2005;293(10):1223-1238.";
        readonly sourceId: "PMID:15755945";
        readonly sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/15755945/";
        readonly doi: "10.1001/jama.293.10.1223";
        readonly doiUrl: "https://doi.org/10.1001/jama.293.10.1223";
        readonly methodsPages: "1224-1225";
    };
    scope: string;
    adaptation: "original_cdss_context" | "other_intervention_adaptation" | "context_unknown";
    studyQuality: {
        criteria: ({
            score: null;
            reason: string;
            evidence: EvidenceReference[];
            judgment: "unknown" | "random" | "quasi_random" | "selected_concurrent_controls";
            criterion: "treatment_allocation" | "unit_of_allocation" | "baseline_differences" | "outcome_objectivity" | "completeness_of_follow_up";
        } | {
            score: null;
            reason: string;
            evidence: EvidenceReference[];
            judgment: "unknown" | "practice_or_other_cluster" | "physician" | "patient";
            criterion: "treatment_allocation" | "unit_of_allocation" | "baseline_differences" | "outcome_objectivity" | "completeness_of_follow_up";
        } | {
            score: null;
            reason: string;
            evidence: EvidenceReference[];
            judgment: "unknown" | "not_reported" | "absent_or_statistically_adjusted" | "present_unadjusted";
            criterion: "treatment_allocation" | "unit_of_allocation" | "baseline_differences" | "outcome_objectivity" | "completeness_of_follow_up";
        } | {
            score: null;
            reason: string;
            evidence: EvidenceReference[];
            judgment: "unknown" | "objective_or_blinded_subjective" | "unblinded_subjective_clearly_defined" | "unblinded_subjective_poorly_defined";
            criterion: "treatment_allocation" | "unit_of_allocation" | "baseline_differences" | "outcome_objectivity" | "completeness_of_follow_up";
        } | {
            score: null;
            reason: string;
            evidence: EvidenceReference[];
            judgment: "unknown" | "above_90_percent" | "from_80_through_90_percent" | "below_80_percent_or_not_described";
            criterion: "treatment_allocation" | "unit_of_allocation" | "baseline_differences" | "outcome_objectivity" | "completeness_of_follow_up";
        } | {
            criterion: "treatment_allocation" | "unit_of_allocation" | "baseline_differences" | "outcome_objectivity" | "completeness_of_follow_up";
            judgment: "unknown" | "not_reported" | "random" | "quasi_random" | "selected_concurrent_controls" | "practice_or_other_cluster" | "physician" | "patient" | "absent_or_statistically_adjusted" | "present_unadjusted" | "objective_or_blinded_subjective" | "unblinded_subjective_clearly_defined" | "unblinded_subjective_poorly_defined" | "above_90_percent" | "from_80_through_90_percent" | "below_80_percent_or_not_described";
            score: 0 | 1 | 2;
            reason: string;
            evidence: EvidenceReference[];
        })[];
        totalScore: number | null;
        maximumScore: number;
    };
    reportingQuality: {
        criterion: "clustering_adjustment" | "power_calculation";
        judgment: string;
        reason: string;
        evidence: EvidenceReference[];
    }[];
    riskOfBias: {
        judgment: "low" | "high" | "unclear";
        reason: string;
        evidence: EvidenceReference[];
        domain: "selection" | "performance" | "detection" | "attrition" | "selective_reporting" | "confounding";
    }[];
    limitations: string[];
};
export {};
