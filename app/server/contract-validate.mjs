// Runtime validators for the shared contract shapes crossing the TS/Python
// boundary. The shared contract (src/shared/contract.ts, mirrored in
// modules/regulatory_identity/contracts.d.ts) is frozen; these validators
// enforce it at runtime on both directions of the boundary.

export const FINDING_STATUSES = ['verified', 'concern', 'not_verified', 'insufficient_evidence', 'not_applicable'];
export const SOURCE_TYPES = ['image', 'audio', 'video', 'screen', 'text'];

export function isEvidenceReference(value) {
  return Boolean(value && typeof value === 'object'
    && typeof value.sourceId === 'string'
    && (value.sourceUrl === undefined || typeof value.sourceUrl === 'string')
    && (value.excerpt === undefined || typeof value.excerpt === 'string')
    && typeof value.retrievedAt === 'string');
}

export function isCheckFinding(value) {
  return Boolean(value && typeof value === 'object'
    && FINDING_STATUSES.includes(value.status)
    && typeof value.summary === 'string'
    && Array.isArray(value.evidence) && value.evidence.every(isEvidenceReference)
    && Array.isArray(value.limitations) && value.limitations.every(l => typeof l === 'string'));
}

export function isCapturedClaim(value) {
  return Boolean(value && typeof value === 'object'
    && typeof value.claimId === 'string' && value.claimId.startsWith('clm_')
    && typeof value.text === 'string' && value.text.length > 0
    && typeof value.language === 'string'
    && SOURCE_TYPES.includes(value.sourceType)
    && (value.productName === undefined || typeof value.productName === 'string')
    && (value.promoterName === undefined || typeof value.promoterName === 'string')
    && (value.ingredientNames === undefined || (Array.isArray(value.ingredientNames) && value.ingredientNames.every(v => typeof v === 'string'))));
}

export function isScanResult(value) {
  return Boolean(value && typeof value === 'object'
    && typeof value.scanId === 'string'
    && Array.isArray(value.capturedClaims) && value.capturedClaims.every(isCapturedClaim)
    && (value.promoterCheck === undefined || isCheckFinding(value.promoterCheck))
    && (value.regulatoryCheck === undefined || isCheckFinding(value.regulatoryCheck))
    && (value.clinicalEvidenceCheck === undefined || isCheckFinding(value.clinicalEvidenceCheck))
    && (value.recallsCheck === undefined || isCheckFinding(value.recallsCheck))
    && (value.patientSafetyCheck === undefined || isCheckFinding(value.patientSafetyCheck))
    && (value.drugClaimCheck === undefined || isCheckFinding(value.drugClaimCheck))
    && typeof value.createdAt === 'string');
}
