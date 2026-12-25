// Step 3: fact extraction. The model reads the kept pages and must cite, for every value,
// the source id and an exact quote. verify.ts then throws out anything it can't back.
import { hasPhrase, type RankedPage } from "./search.ts";
import type { Identification } from "./identify.ts";
import { chatJson, type ChatOptions, type Provider } from "./llm.ts";

export interface Cited {
  value: string;
  source: string;
  quote: string;
  role?: string;
  amount?: string;
}

export interface Extraction {
  product_name: Cited[];
  maker: Cited[];
  address: Cited[];
  category: Cited[];
  active_ingredients: Cited[];
  other_ingredients: Cited[];
  variants: Cited[];
  warnings: Cited[];
  regulatory_actions: Cited[];
}

export const FIELDS: (keyof Extraction)[] = [
  "product_name", "maker", "address", "category", "active_ingredients", "other_ingredients", "variants", "warnings", "regulatory_actions",
];

// Lines worth showing the model: identity, label panels, legal text, warnings.
const KEYWORDS =
  /ingredient|supplement facts|serving|proprietary|blend|owned|operated|manufactur|distribut|\binc\b|\bllc\b|\bltd\b|\bcorp|suite|blvd|street|avenue|dietary supplement|not been evaluated|warning|caution|recall|contains|\bmg\b|mcg|flavou?r|21\+|pregnan|consult/i;

/** Relevant windows of a page (keyword sentences ± a neighbour), capped in length. */
export function windowText(page: RankedPage, brand: string, cap = 1800): string {
  const parts = page.text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map((p) => p.trim()).filter(Boolean);
  const keep = new Set<number>();
  parts.forEach((p, i) => {
    if (KEYWORDS.test(p) || hasPhrase(p, brand)) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < parts.length) keep.add(j);
  });
  // Legal lines (who makes it, the category statement) go first so the length cap never drops them.
  const legal = (s: string) => /owned and operated|operated by|manufactured|distributed by|\binc\b|\bllc\b|dietary supplement|not been evaluated|\bsuite\b|\bblvd\b/i.test(s);
  const ordered = [...keep].sort((a, b) => Number(legal(parts[b]!)) - Number(legal(parts[a]!)) || a - b);
  let out = "";
  for (const i of ordered) {
    if (out.length + parts[i]!.length > cap) continue;
    out += `${parts[i]}\n`;
  }
  return out.trim();
}

const SYSTEM =
  "You extract facts about ONE specific product from the web pages given. Use only those pages. " +
  "For every value give the source id and a quote copied character-for-character from that source (at most 200 characters) that contains the value. " +
  "Ignore other products, other brands and other companies on the pages. Leave a field empty rather than guess.";

const FIELD_TEXT: Record<keyof Extraction, string> = {
  product_name: '"product_name": the product\'s full name',
  maker:
    '"maker": companies behind it, including the legal entity that owns or operates the brand\'s official website (often named in its terms of service or privacy policy, e.g. "X, Inc."); role = "owner" | "manufacturer" | "distributor" | "brand partner"; never the brand name itself',
  address: '"address": the company\'s postal address',
  category:
    '"category": how the product is classed, value one of "dietary_supplement" | "drug" | "food" | "cannabis_hemp" | "cosmetic" | "other" (the FDA disclaimer "These statements have not been evaluated by the Food and Drug Administration" counts as dietary_supplement)',
  active_ingredients: '"active_ingredients": one item per ingredient (split lists), for this variant when the page says so',
  other_ingredients: '"other_ingredients": one item per inactive ingredient',
  variants: '"variants": every flavor or variant of this product line, including the one pictured',
  warnings: '"warnings": label warnings and restrictions',
  regulatory_actions: '"regulatory_actions": recalls, FDA or FTC warning letters, bans or lawsuits that explicitly name this product or its maker',
};

/** Two focused passes read better than one long prompt: who makes it, and what is in it. */
export const FOCUS: Record<"identity" | "composition", (keyof Extraction)[]> = {
  identity: ["product_name", "maker", "address", "category", "warnings", "regulatory_actions"],
  composition: ["active_ingredients", "other_ingredients", "variants"],
};

export async function extractFacts(
  id: Identification,
  pages: RankedPage[],
  providers: Provider[],
  options: ChatOptions = {},
  fields: (keyof Extraction)[] = FIELDS,
): Promise<{ extraction: Extraction; provider: string; shown: Map<string, string> }> {
  const brand = id.brand ?? "";
  const shown = new Map<string, string>();
  const blocks = pages.map((p) => {
    const text = windowText(p, brand, p.cls === "official" ? 2600 : 1600);
    shown.set(p.id, text);
    return `[${p.id}] (${p.cls}) ${p.url}\n${text}`;
  });
  const user = `Product: brand "${brand}"${id.productLine ? `, line "${id.productLine}"` : ""}${id.variant ? `, variant "${id.variant}"` : ""}${id.form ? `, form ${id.form}` : ""}.

Pages:
${blocks.join("\n\n")}

Return only JSON with these arrays (each item {"value","source","quote"}, plus "role" for maker and "amount" for ingredients when stated):
{${fields.map((f) => FIELD_TEXT[f]).join(",\n ")}}`;
  const { data, provider } = await chatJson<Partial<Record<keyof Extraction, unknown>>>(
    providers,
    [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
    { ...options, timeoutMs: options.timeoutMs ?? 45_000 },
  );
  const extraction = Object.fromEntries(FIELDS.map((f) => [f, fields.includes(f) ? cleanList(data[f]) : []])) as unknown as Extraction;
  return { extraction, provider, shown };
}

/** Joins the passes (and rule results) into one extraction for verification. */
export function mergeExtractions(...parts: Partial<Extraction>[]): Extraction {
  return Object.fromEntries(FIELDS.map((f) => [f, parts.flatMap((p) => p[f] ?? [])])) as unknown as Extraction;
}

function cleanList(value: unknown): Cited[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const r = item as Record<string, unknown>;
    if (typeof r["value"] !== "string" || typeof r["source"] !== "string" || typeof r["quote"] !== "string") return [];
    return [{
      value: r["value"].trim(),
      source: r["source"].trim().replace(/^\[|\]$/g, ""),
      quote: r["quote"].trim(),
      ...(typeof r["role"] === "string" ? { role: r["role"] } : {}),
      ...(typeof r["amount"] === "string" && r["amount"].trim() ? { amount: r["amount"].trim() } : {}),
    }];
  });
}
