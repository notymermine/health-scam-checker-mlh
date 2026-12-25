/**
 * Shared contract consumed by Agent 04. Do not modify: change requests go
 * through the contract owner, not this module.
 */
export interface CapturedClaim {
  claimId: string;
  text: string;
  language: string;
  productName?: string;
  ingredientNames?: string[];
  promoterName?: string;
  sourceType: "image" | "audio" | "video" | "screen" | "text";
}

export type SourceType = CapturedClaim["sourceType"];
