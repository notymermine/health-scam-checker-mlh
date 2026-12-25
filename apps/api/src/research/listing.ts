// The product's own FDA drug listing (openFDA NDC directory), found from what the research
// confirmed rather than from the brand alone. "Tylenol" matches 100+ listings, too many for the
// FDA check to conclude anything. Narrowed to brand + variant, the maker as labeler, the active
// ingredient and strength, the dosage form and the pack size on the image, it matches a handful
// that share one marketing category. Supplements have no listing, so nothing is found for them.
import { fold } from "./identify.ts";
import { canonicalIngredient, companyCore } from "./verify.ts";

interface NdcRecord {
  product_ndc?: string;
  brand_name?: string;
  labeler_name?: string;
  dosage_form?: string;
  marketing_category?: string;
  /** For monograph drugs, the monograph ("M013"); else the application ("NDA019872"). */
  application_number?: string;
  product_type?: string;
  active_ingredients?: { name?: string; strength?: string }[];
  packaging?: { description?: string }[];
}

export interface DrugListing {
  /** As FDA lists it ("TYLENOL Extra Strength"). */
  brandName: string;
  /** "Kenvue Brands LLC". */
  labeler: string;
  /** One matching listing, checked as representative of the rest. */
  productNdc: string;
  /** "OTC MONOGRAPH DRUG", shared by every matching listing. */
  marketingCategory: string;
  /** "M013" (the monograph) or "NDA019872", when every matching listing shares it. */
  applicationNumber: string | null;
  /** "HUMAN OTC DRUG" or "HUMAN PRESCRIPTION DRUG". */
  productType: string;
  /** The listed active ingredients and strengths ("ACETAMINOPHEN", "500 mg/1"). */
  actives: { name: string; strength: string }[];
  /** Listings by this labeler that fit everything the research knows. */
  matches: number;
  /** The image's pack size ("225") appears in the matching listings' packaging. */
  packCount: number | null;
  url: string;
}

export interface ListingInput {
  /** Words tying a listing to this product (its line, its actives) when the brand sells many. */
  anchors?: string[];
  brand: string;
  variant: string | null;
  productLine: string | null;
  /** Confirmed makers; a listing must be labeled by one of them. */
  makers: string[];
  actives: { name: string; amount?: string }[];
  form: string | null;
  visibleText: string;
}

const NDC = "https://api.fda.gov/drug/ndc.json";

/** "225 count", "225 Caplets", "100 ct" → 225. */
export function packCountFrom(text: string): number | null {
  const match = /\b(\d{1,4})\s*(?:-\s*)?(?:count|ct|caplets?|tablets?|capsules?|gelcaps?|softgels?|liquid gels|geltabs?|gummies|lozenges)\b/i.exec(text);
  const n = match ? Number(match[1]) : NaN;
  return n >= 2 ? n : null;
}

const FORMS: [RegExp, RegExp][] = [
  [/caplet|tablet|geltab/i, /^TABLET/],
  [/capsule|gelcap|softgel|liquid ?gel/i, /^CAPSULE/],
  [/liquid|syrup|suspension|solution|drops/i, /SOLUTION|SUSPENSION|LIQUID|SYRUP|ELIXIR/],
  [/powder|packet/i, /POWDER|GRANULE/],
  [/gumm|chewable/i, /CHEWABLE|GUMMY/],
];

/** "500 mg each", "500 mg/1", "500MG" → "500mg". */
const strengthKey = (s: string) => {
  const m = /(\d+(?:\.\d+)?)\s*(mcg|mg|g|ml|iu|%)/i.exec(s);
  return m ? `${Number(m[1])}${m[2]!.toLowerCase()}` : "";
};

export async function findDrugListing(
  input: ListingInput,
  options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<DrugListing | null> {
  const makers = input.makers.map((m) => fold(companyCore(m))).filter((m) => m.length >= 3);
  if (!makers.length) return null; // without a confirmed maker, a name match could be anyone's product
  const names = [...new Set([
    input.variant ? `${input.brand} ${input.variant}` : "",
    input.productLine ? `${input.brand} ${input.productLine}` : "",
    // The bare brand only for a one-product brand: for a store brand it would match anything.
    input.anchors?.length ? "" : input.brand,
  ].filter(Boolean))];
  const fetchImpl = options.fetch ?? fetch;
  const actives = new Set(input.actives.map((a) => canonicalIngredient(a.name).key));
  const strengths = input.actives.map((a) => strengthKey(a.amount ?? "")).filter(Boolean);
  // The form printed on the pack ("225 Caplets") beats the model's own label for it.
  const printed = FORMS.find(([words]) => words.test(input.visibleText))?.[1];
  const formRule = printed ?? FORMS.find(([words]) => input.form && words.test(input.form))?.[1];
  const packCount = packCountFrom(input.visibleText);

  for (const name of names) {
    if (!/^[\w .+()/'%&-]{2,120}$/.test(name)) continue;
    const url = `${NDC}?${new URLSearchParams({ search: `brand_name:"${name}"`, limit: "100" })}`;
    let records: NdcRecord[];
    try {
      const timeout = AbortSignal.timeout(8_000);
      const response = await fetchImpl(url, {
        redirect: "error",
        headers: { accept: "application/json" },
        signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
      });
      if (response.status === 404) continue; // openFDA's "no matches"
      if (!response.ok) return null;
      const body = (await response.json()) as { results?: unknown };
      records = Array.isArray(body.results) ? (body.results as NdcRecord[]) : [];
    } catch {
      return null;
    }

    let fits = records.filter((r) => {
      if (!r.product_ndc || !r.brand_name || !r.labeler_name || !r.marketing_category) return false;
      if (/KIT/i.test(r.dosage_form ?? "") || r.brand_name.includes("/")) return false;
      // The listing must name this product, not only its brand: its line or one of its actives.
      if (input.anchors?.length) {
        const named = ` ${fold(`${r.brand_name} ${(r.active_ingredients ?? []).map((a) => a.name ?? "").join(" ")}`)} `;
        if (!input.anchors.some((a) => named.includes(` ${fold(a)} `))) return false;
      }
      const labeler = fold(companyCore(r.labeler_name));
      if (!makers.some((m) => labeler === m || labeler.startsWith(`${m} `) || m.startsWith(`${labeler} `))) return false;
      const listed = (r.active_ingredients ?? []).map((a) => canonicalIngredient(a.name ?? "").key);
      if (actives.size && (listed.length !== actives.size || !listed.every((a) => actives.has(a)))) return false;
      const listedStrengths = (r.active_ingredients ?? []).map((a) => strengthKey(a.strength ?? ""));
      if (strengths.length && !strengths.every((s) => listedStrengths.includes(s))) return false;
      return true;
    });
    // The form narrows only when it leaves something: a mislabelled form must not empty the set.
    const inForm = formRule ? fits.filter((r) => formRule.test(r.dosage_form ?? "")) : fits;
    if (inForm.length) fits = inForm;
    if (!fits.length) continue;

    const inPack = packCount
      ? fits.filter((r) => (r.packaging ?? []).some((p) => new RegExp(`(^|[^\\d.])${packCount}\\s+[A-Z]`).test(p.description ?? "")))
      : [];
    if (inPack.length) fits = inPack;
    // One answer only when every fitting listing says the same thing; otherwise the FDA check
    // gets the name and maker and reports the conflict itself.
    const categories = new Set(fits.map((r) => r.marketing_category!.toUpperCase()));
    if (categories.size !== 1) return null;
    const chosen = [...fits].sort((a, b) => a.product_ndc!.localeCompare(b.product_ndc!))[0]!;
    const applications = new Set(fits.map((r) => r.application_number ?? ""));
    return {
      brandName: chosen.brand_name!,
      labeler: chosen.labeler_name!,
      productNdc: chosen.product_ndc!,
      marketingCategory: chosen.marketing_category!,
      applicationNumber: applications.size === 1 && chosen.application_number ? chosen.application_number : null,
      productType: chosen.product_type ?? "",
      actives: (chosen.active_ingredients ?? []).map((a) => ({ name: a.name ?? "", strength: a.strength ?? "" })).filter((a) => a.name),
      matches: fits.length,
      packCount: inPack.length ? packCount : null,
      url,
    };
  }
  return null;
}
