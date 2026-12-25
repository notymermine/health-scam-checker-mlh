// Step 1: what product is in the picture? The vision model reads the image; rules then
// check its answer against the text it says it saw, and build the search queries.
import { chatJson, type ChatOptions, type Provider } from "./llm.ts";

export interface Identification {
  brand: string | null;
  productLine: string | null;
  variant: string | null;
  form: string | null;
  seller: string | null;
  otherVariants: string[];
  visibleText: string;
  categoryGuess: string;
  /** False when the brand isn't in the text the model transcribed: treat it as a guess. */
  brandVisible: boolean;
  provider: string;
}

export const IDENTIFY_SYSTEM =
  "You identify consumer health products (supplements, drugs, wellness products) in screenshots of ads, shops and packaging so they can be researched online. Copy names exactly as printed. Never guess text you cannot read.";

export const IDENTIFY_USER = `Return only a JSON object:
{"brand": brand name exactly as printed, or null,
 "product_line": product line or product name as printed (without the brand or flavor), or null,
 "variant": flavor or variant as printed, or null,
 "form": "tablet"|"capsule"|"gummy"|"powder"|"liquid"|"drink"|"topical"|"vape"|"other"|null,
 "seller": advertiser, shop, website or handle as printed, or null,
 "other_variants": [other variant names visible],
 "visible_text": "all text in the image, lines separated by \\n",
 "category_guess": "dietary_supplement"|"drug"|"food"|"cannabis_hemp"|"cosmetic"|"device"|"other"|"unknown"}`;

interface Raw {
  brand?: unknown;
  product_line?: unknown;
  variant?: unknown;
  form?: unknown;
  seller?: unknown;
  other_variants?: unknown;
  visible_text?: unknown;
  category_guess?: unknown;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim() : null);
export const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export async function identifyProduct(dataUrl: string, providers: Provider[], options: ChatOptions = {}): Promise<Identification> {
  const { data, provider } = await chatJson<Raw>(
    providers,
    [
      { role: "system", content: IDENTIFY_SYSTEM },
      { role: "user", content: [{ type: "text", text: IDENTIFY_USER }, { type: "image_url", image_url: { url: dataUrl } }] },
    ],
    options,
  );
  const visibleText = typeof data.visible_text === "string" ? data.visible_text : "";
  const brand = str(data.brand);
  return {
    brand,
    productLine: str(data.product_line),
    variant: str(data.variant),
    form: str(data.form),
    seller: str(data.seller),
    otherVariants: Array.isArray(data.other_variants) ? data.other_variants.map(str).filter((v): v is string => Boolean(v)).slice(0, 8) : [],
    visibleText,
    categoryGuess: str(data.category_guess) ?? "unknown",
    brandVisible: Boolean(brand && fold(visibleText).includes(fold(brand))),
    provider,
  };
}

const titleCase = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : s);

/**
 * Queries are built by rule, not by the model: the brand is quoted (so "Ferris Wheel"
 * can't match amusement rides) and always paired with a product word.
 */
export function buildQueries(id: Identification): string[] {
  if (!id.brand) return [];
  const brand = `"${titleCase(id.brand)}"`;
  const line = id.productLine ? titleCase(id.productLine) : null;
  const form = id.form && id.form !== "other" ? `${id.form}s` : null;
  const product = [line, id.variant ? titleCase(id.variant) : null, form].filter(Boolean).join(" ");
  const anchor = line ?? form ?? "product";
  return [
    `${brand} ${product}`.trim(),
    `${brand} ${anchor} ingredients supplement facts`,
    `${brand} ${anchor} company manufacturer`,
  ];
}

/** Words a relevant page must mention besides the brand. */
export function anchorTerms(id: Identification): string[] {
  const terms = [id.productLine, id.variant, id.form, ...id.otherVariants].filter((t): t is string => Boolean(t)).map(fold);
  return [...new Set(terms.filter((t) => t.length >= 3))];
}
