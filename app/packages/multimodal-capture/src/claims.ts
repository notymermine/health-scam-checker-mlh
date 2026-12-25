import type { CapturedClaim } from "./contract.js";
import { buildContractClaim } from "./extraction/extract.js";
import type { ExtractedClaim, OptionalClaimField } from "./types.js";

function rank(item: ExtractedClaim): number {
  return (item.status === "exact" ? 2 : 0) + (item.transcript.confidence ?? 0.5);
}

/**
 * Accumulates claims across frames, segments and uploads. The same claim seen
 * again (same `claimId`) is kept once; a better reading replaces a worse one.
 */
export class ClaimCollector {
  readonly #items = new Map<string, ExtractedClaim>();

  /** Returns the items that were new or replaced an earlier reading. */
  add(items: readonly ExtractedClaim[]): ExtractedClaim[] {
    const changed: ExtractedClaim[] = [];
    for (const item of items) {
      const existing = this.#items.get(item.claim.claimId);
      if (existing && rank(existing) >= rank(item)) continue;
      this.#items.set(item.claim.claimId, item);
      changed.push(item);
    }
    return changed;
  }

  update(item: ExtractedClaim): void {
    this.#items.set(item.claim.claimId, item);
  }

  list(): ExtractedClaim[] {
    return [...this.#items.values()];
  }

  clear(): void {
    this.#items.clear();
  }

  get size(): number {
    return this.#items.size;
  }
}

export interface ToCapturedClaimsOptions {
  /** Include claims with `status: "uncertain"`. Off by default: those need review first. */
  includeUncertain?: boolean;
}

/** The hand-off to Agent 04: fresh objects with only the contract's keys. */
export function toCapturedClaims(
  items: readonly ExtractedClaim[],
  options: ToCapturedClaimsOptions = {},
): CapturedClaim[] {
  return items
    .filter((item) => options.includeUncertain || item.status === "exact")
    .map((item) => buildContractClaim(item.claim, item.fields));
}

/** Records that a person accepted an inferred field, copying it into the contract object. */
export function acceptInferredField(item: ExtractedClaim, field: OptionalClaimField): ExtractedClaim {
  const confirm = <T extends { certainty: string }>(e: T): T =>
    e.certainty === "inferred" ? { ...e, certainty: "user-confirmed" } : e;
  const fields: ExtractedClaim["fields"] = { ...item.fields };
  if (field === "ingredientNames") {
    fields.ingredientNames = item.fields.ingredientNames.map(confirm);
  } else {
    const evidence = item.fields[field];
    if (!evidence) return item;
    fields[field] = confirm(evidence);
  }
  return { ...item, fields, claim: buildContractClaim(item.claim, fields) };
}
