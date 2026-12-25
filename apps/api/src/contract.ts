// Runtime checks that responses honour the shared contract (src/shared/contract.ts)
// plus the VeriHealthScan extension. The scan route refuses to send anything that fails.
import type { CapturedClaim, CheckFinding, VeriHealthScan } from "./types.ts";

const STATUSES = new Set(["verified", "concern", "not_verified", "insufficient_evidence", "not_applicable"]);
const SOURCE_TYPES = new Set(["image", "audio", "video", "screen", "text"]);
const CLAIM_KEYS = new Set(["claimId", "text", "language", "productName", "ingredientNames", "promoterName", "sourceType"]);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";

export function isCheckFinding(value: unknown): value is CheckFinding {
  if (!isObject(value)) return false;
  return (
    isString(value["status"]) &&
    STATUSES.has(value["status"]) &&
    isString(value["summary"]) &&
    Array.isArray(value["limitations"]) &&
    value["limitations"].every(isString) &&
    Array.isArray(value["evidence"]) &&
    value["evidence"].every(
      (e) =>
        isObject(e) &&
        isString(e["sourceId"]) &&
        isString(e["retrievedAt"]) &&
        (e["sourceUrl"] === undefined || isString(e["sourceUrl"])) &&
        (e["excerpt"] === undefined || isString(e["excerpt"])),
    )
  );
}

export function isCapturedClaim(value: unknown): value is CapturedClaim {
  if (!isObject(value)) return false;
  if (Object.keys(value).some((k) => !CLAIM_KEYS.has(k))) return false;
  return (
    isString(value["claimId"]) &&
    isString(value["text"]) &&
    isString(value["language"]) &&
    isString(value["sourceType"]) &&
    SOURCE_TYPES.has(value["sourceType"]) &&
    (value["productName"] === undefined || isString(value["productName"])) &&
    (value["promoterName"] === undefined || isString(value["promoterName"])) &&
    (value["ingredientNames"] === undefined || (Array.isArray(value["ingredientNames"]) && value["ingredientNames"].every(isString)))
  );
}

/** Problems with a VeriHealthScan, or an empty list when it's valid. */
export function scanProblems(value: unknown): string[] {
  if (!isObject(value)) return ["not an object"];
  const problems: string[] = [];
  if (!isString(value["scanId"])) problems.push("scanId");
  if (!isString(value["createdAt"]) || Number.isNaN(Date.parse(value["createdAt"]))) problems.push("createdAt");
  if (value["source"] !== "screenshot" && value["source"] !== "camera") problems.push("source");
  if (!Array.isArray(value["capturedClaims"]) || !value["capturedClaims"].every(isCapturedClaim)) problems.push("capturedClaims");
  for (const key of ["promoterCheck", "regulatoryCheck", "clinicalEvidenceCheck", "patientSafetyCheck", "complaintsCheck"]) {
    if (value[key] !== undefined && !isCheckFinding(value[key])) problems.push(key);
  }
  if (value["promoterCheck"] !== undefined) problems.push("promoterCheck must stay unset (check removed)");
  if (value["patientSafetyCheck"] !== undefined) problems.push("patientSafetyCheck must stay unset (no patient data)");
  const processing = value["processing"];
  if (!isObject(processing) || !isString(processing["ocr"]) || typeof processing["mock"] !== "boolean" || !isString(processing["notice"]) || !Array.isArray(processing["issues"])) {
    problems.push("processing");
  }
  return problems;
}

export function isVeriHealthScan(value: unknown): value is VeriHealthScan {
  return scanProblems(value).length === 0;
}
