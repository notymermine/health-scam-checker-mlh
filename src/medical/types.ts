import type { AuditLog } from './audit.js';
import type { TransportPolicy } from './http.js';
import type { EvidenceReference } from '../shared/contract.js';

export type FetchFunction = (url: string, init?: RequestInit) => Promise<Response>;
export interface ClientOptions { fetch?: FetchFunction; now?: () => Date; timeoutMs?: number; audit?: AuditLog; transportPolicy?: TransportPolicy }
export type StudyDesign = 'systematic_review' | 'meta_analysis' | 'rct' | 'cluster_rct' | 'prospective_controlled_trial' | 'observational' |
  'in_vitro' | 'animal' | 'case_report' | 'narrative_review' | 'registry' | 'unknown';
export const dimensions = ['population', 'intervention', 'comparator', 'outcome', 'formulation', 'dose'] as const;
export type Dimension = typeof dimensions[number];
// Values must be curated from source passages, not inferred from ingredient/title similarity.
// Dose includes units, route, frequency and duration; normalize equivalent values upstream.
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
export interface RetrievalResult { studies: Study[]; limitations: string[]; nextPageToken?: string }
export interface StudyExtraction {
  dimensions: Partial<Record<Dimension, { value: string; evidence: EvidenceReference }>>;
  result?: { direction: 'benefit' | 'no_benefit' | 'harm' | 'unknown'; evidence: EvidenceReference };
}

export function hasEvidence(ref: EvidenceReference): boolean {
  return Boolean(ref.sourceId.trim() && ref.sourceUrl && /^https:\/\//.test(ref.sourceUrl) &&
    ref.excerpt?.trim() && Number.isFinite(Date.parse(ref.retrievedAt)));
}
export function sourceContains(study: Study, ref: EvidenceReference): boolean {
  return hasEvidence(ref) && ref.sourceId === study.reference.sourceId &&
    ref.sourceUrl === study.reference.sourceUrl &&
    [study.title, study.abstract, study.fullText].some(text => text?.includes(ref.excerpt!));
}
export function deduplicateStudies(studies: Study[]): Study[] {
  const ids = new Set<string>(); const dois = new Set<string>();
  return studies.filter(study => {
    const doi = study.doi?.toLowerCase().replace(/^https?:\/\/(dx\.)?doi.org\//, '').trim();
    const duplicate = ids.has(study.id) || Boolean(doi && dois.has(doi));
    ids.add(study.id); if (doi) dois.add(doi);
    return !duplicate;
  });
}
