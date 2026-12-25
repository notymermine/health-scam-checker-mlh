// Shared contract types (frozen; mirrors src/shared/contract.ts and
// modules/regulatory_identity/contracts.d.ts verbatim in shape).
export type FindingStatus = 'verified' | 'concern' | 'not_verified' | 'insufficient_evidence' | 'not_applicable';
export interface EvidenceReference { sourceId: string; sourceUrl?: string; excerpt?: string; retrievedAt: string }
export interface CheckFinding { status: FindingStatus; summary: string; evidence: EvidenceReference[]; limitations: string[]; details?: Record<string, unknown> }
export interface CapturedClaim { claimId: string; text: string; language: string; productName?: string; ingredientNames?: string[]; promoterName?: string; sourceType: 'image' | 'audio' | 'video' | 'screen' | 'text' }
export interface ScanResult {
  scanId: string;
  capturedClaims: CapturedClaim[];
  promoterCheck?: CheckFinding;
  regulatoryCheck?: CheckFinding;
  clinicalEvidenceCheck?: CheckFinding;
  recallsCheck?: CheckFinding;
  // Retained for shared-contract compatibility with teammate modules; this app
  // never emits them (removed scope: patient-safety verdicts; approved-use
  // comparison is folded into regulatoryCheck.details.approvedUseComparison).
  patientSafetyCheck?: CheckFinding;
  drugClaimCheck?: CheckFinding;
  createdAt: string;
  meta: { captureAdapters: string; medicalEvidence: string; recalls: string; regulatoryLookups: string; drugClaimComparison?: string; identifierScreen?: string; productGate?: string };
}
