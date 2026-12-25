import type { CategoryEvidence } from "../types.js";

/**
 * Wording that only appears on (or about) products sold as US dietary supplements:
 * the "Supplement Facts" panel, the category name itself, and the DSHEA disclaimer
 * required next to structure/function claims.
 */
const SUPPLEMENT_PATTERNS = [
  /\bSupplement\s+Facts\b/iu,
  /\bdietary\s+supplements?\b/iu,
  /\bThese\s+statements\s+have\s+not\s+been\s+evaluated\s+by\s+the\s+(?:U\.?\s?S\.?\s+)?Food\s+(?:and|&)\s+Drug\s+Administration\b/iu,
];

/**
 * The category the text declares for the product, if any. Only the verbatim
 * declaration counts; nothing is inferred from ingredients or claims.
 */
export function detectDeclaredCategory(text: string): CategoryEvidence | undefined {
  let first: RegExpExecArray | null = null;
  for (const pattern of SUPPLEMENT_PATTERNS) {
    const match = pattern.exec(text);
    if (match && (!first || match.index < first.index)) first = match;
  }
  if (!first) return undefined;
  return {
    value: "dietary_supplement",
    certainty: "exact",
    text: first[0],
    span: { start: first.index, end: first.index + first[0].length },
  };
}
