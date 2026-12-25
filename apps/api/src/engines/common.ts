import type { CheckFinding, ProductInput } from "../types.ts";

export const NO_PRODUCT = "Product not identified from the image.";

/** A check that couldn't reach a conclusion. Never a pass, never a fail. */
export function abstain(summary: string, limitations: string[] = []): CheckFinding {
  return { status: "insufficient_evidence", summary, evidence: [], limitations };
}

/** Limitation added to every product-based finding when the name is a guess. */
export function productCaveats(product: ProductInput): string[] {
  return product.certainty === "inferred"
    ? [`The product name "${product.name}" was detected from the image, not confirmed; results depend on it being right.`]
    : [];
}

/** Trademark signs and quotes aren't part of a searchable name. */
export function searchableName(name: string): string {
  return name.replace(/[™®©"“”]/gu, "").replace(/\s+/gu, " ").trim();
}

export function reason(error: unknown): string {
  if (error instanceof Error) return error.name === "AbortError" || error.name === "TimeoutError" ? "timed out" : error.message.slice(0, 120);
  return "unknown error";
}
