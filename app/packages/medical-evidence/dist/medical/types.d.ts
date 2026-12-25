import type { AuditLog } from './audit.js';
import type { TransportPolicy } from './http.js';
import type { EvidenceReference } from '../shared/contract.js';
export type FetchFunction = (url: string, init?: RequestInit) => Promise<Response>;
export interface ClientOptions {
    fetch?: FetchFunction;
    now?: () => Date;
    timeoutMs?: number;
    audit?: AuditLog;
    transportPolicy?: TransportPolicy;
}
export type StudyDesign = 'systematic_review' | 'meta_analysis' | 'rct' | 'cluster_rct' | 'prospective_controlled_trial' | 'observational' | 'in_vitro' | 'animal' | 'case_report' | 'narrative_review' | 'registry' | 'unknown';
export declare const dimensions: readonly ["population", "intervention", "comparator", "outcome", "formulation", "dose"];
export type Dimension = typeof dimensions[number];
export type ClaimStructure = Partial<Record<Dimension, string>>;
export interface Study {
    id: string;
    title: string;
    doi?: string;
    design: StudyDesign;
    abstract?: string;
    fullText?: string;
    reference: EvidenceReference;
    limitations: string[];
}
export interface RetrievalResult {
    studies: Study[];
    limitations: string[];
    nextPageToken?: string;
}
export interface StudyExtraction {
    dimensions: Partial<Record<Dimension, {
        value: string;
        evidence: EvidenceReference;
    }>>;
    result?: {
        direction: 'benefit' | 'no_benefit' | 'harm' | 'unknown';
        evidence: EvidenceReference;
    };
}
export declare function hasEvidence(ref: EvidenceReference): boolean;
export declare function sourceContains(study: Study, ref: EvidenceReference): boolean;
export declare function deduplicateStudies(studies: Study[]): Study[];
