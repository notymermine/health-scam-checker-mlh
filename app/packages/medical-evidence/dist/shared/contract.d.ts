export type FindingStatus = "verified" | "concern" | "not_verified" | "insufficient_evidence" | "not_applicable";
export interface EvidenceReference {
    sourceId: string;
    sourceUrl?: string;
    excerpt?: string;
    retrievedAt: string;
}
export interface CheckFinding {
    status: FindingStatus;
    summary: string;
    evidence: EvidenceReference[];
    limitations: string[];
}
export interface CapturedClaim {
    claimId: string;
    text: string;
    language: string;
    productName?: string;
    ingredientNames?: string[];
    promoterName?: string;
    sourceType: "image" | "audio" | "video" | "screen" | "text";
}
export interface ScanResult {
    scanId: string;
    capturedClaims: CapturedClaim[];
    promoterCheck?: CheckFinding;
    regulatoryCheck?: CheckFinding;
    clinicalEvidenceCheck?: CheckFinding;
    patientSafetyCheck?: CheckFinding;
    createdAt: string;
}
