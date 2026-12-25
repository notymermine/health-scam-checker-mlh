// The review layer's fixed rules: what each product category means for the three checks, the
// curated ingredient alerts, the guards every model sentence must pass, and the plain-language
// fallback used when no model answers. Rules never raise a product to "verified".
import type { CheckFinding } from "../types.ts";

export type CheckKey = "regulatory" | "complaints" | "clinical";
export const CHECKS: CheckKey[] = ["regulatory", "complaints", "clinical"];
export const CHECK_NAMES: Record<CheckKey, string> = {
  regulatory: "FDA Approval Status",
  complaints: "Manufacturer Complaints",
  clinical: "Clinical Trials Quality",
};

export type Category = "dietary_supplement" | "otc_drug" | "prescription_drug" | "unknown";

/**
 * What the category means for reading the checks. The supplement rule lives here: FDA does not
 * approve supplements before sale, and they need no trials, so those gaps are regulatory context,
 * not failed checks, and not a sign of a scam either way.
 */
export const CATEGORY_CONTEXT: Record<Category, { context: string; regulatory: string; clinical: string }> = {
  dietary_supplement: {
    context:
      "This is sold as a dietary supplement. FDA does not approve supplements before they are sold, and makers don't have to run clinical trials. The maker is responsible for safety and for honest labels; FDA and the FTC step in after problems appear.",
    regulatory:
      "No FDA approval is expected for a supplement, so its absence is normal and not a warning sign. What matters instead is the maker's record of recalls and warning letters.",
    clinical:
      "Supplements don't need trials before sale. Few or no trials means its benefits are unproven, not that it is fake, and not that it works.",
  },
  otc_drug: {
    context:
      "This is an over-the-counter drug. FDA either approved it or sets the ingredients, doses and label wording it must follow (an OTC monograph).",
    regulatory: "For an OTC drug, the FDA listing shows which rules it is sold under.",
    clinical: "FDA's monograph or approval covers the uses on the label; studies on other uses are a separate question.",
  },
  prescription_drug: {
    context: "This is a prescription drug. FDA approval is required before sale.",
    regulatory: "A prescription drug should have an FDA approval record.",
    clinical: "Approval included FDA's review of its trials for the approved uses.",
  },
  unknown: {
    context:
      "We couldn't confirm what kind of product this is, so each check is read without assuming it is a drug or a supplement.",
    regulatory: "Without a confirmed category, a missing FDA record could mean a supplement (normal) or an unlisted drug (a concern).",
    clinical: "Study counts say how much research exists, not whether the product works.",
  },
};

/** Ingredients FDA has acted against, with the FDA page that says so. Checked by hand. */
export const INGREDIENT_ALERTS: { pattern: RegExp; name: string; text: string; url: string }[] = [
  {
    pattern: /\b(dmaa|1,3-dimethylamylamine|methylhexanamine|geranium extract)\b/i,
    name: "DMAA",
    text: "FDA says DMAA is not a lawful dietary ingredient and has warned it can raise blood pressure and cause heart problems.",
    url: "https://www.fda.gov/food/dietary-supplement-ingredient-directory/dmaa-products-marketed-dietary-supplements",
  },
  {
    pattern: /\btianeptine\b/i,
    name: "tianeptine",
    text: "FDA has warned that tianeptine products are linked to serious harm, overdoses and death.",
    url: "https://www.fda.gov/consumers/consumer-updates/tianeptine-products-linked-serious-harm-overdoses-death",
  },
  {
    pattern: /\b(kratom|mitragyn\w*|7-hydroxymitragynine)\b/i,
    name: "kratom",
    text: "FDA has warned consumers not to use kratom and does not consider it a lawful dietary ingredient.",
    url: "https://www.fda.gov/news-events/public-health-focus/fda-and-kratom",
  },
  {
    pattern: /\bphenibut\b/i,
    name: "phenibut",
    text: "FDA says phenibut does not meet the definition of a dietary ingredient.",
    url: "https://www.fda.gov/food/dietary-supplement-ingredient-directory/phenibut-dietary-supplements",
  },
  {
    pattern: /\b(ephedra|ephedrine|ma huang)\b/i,
    name: "ephedrine alkaloids",
    text: "Supplements containing ephedrine alkaloids (ephedra) are banned in the US (21 CFR 119.1).",
    url: "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-119/section-119.1",
  },
  {
    pattern: /\b(sibutramine|phenolphthalein)\b/i,
    name: "hidden weight-loss drugs",
    text: "FDA has found sibutramine and phenolphthalein hidden in weight-loss products and warns against them.",
    url: "https://www.fda.gov/drugs/medication-health-fraud/tainted-weight-loss-products",
  },
];

export function ingredientAlerts(ingredients: string[]): (typeof INGREDIENT_ALERTS)[number][] {
  return INGREDIENT_ALERTS.filter((a) => ingredients.some((i) => a.pattern.test(i)));
}

/**
 * Guards for any sentence a model writes. It must not give a single verdict ("safe", "a scam"),
 * advise the reader personally, include a link, or use a number the inputs don't contain.
 */
const VERDICT = /\b(scam|fraud(ulent)?|legit(imate)?|trustworthy|untrustworthy|(is|are|looks|seems) (safe|unsafe|dangerous|fine)|safe to (take|use)|verdict|overall (score|rating))\b/i;
const ADVICE = /\b(you should|we recommend|i recommend|don't take|do not take|stop taking|start taking|take (\d|one|two)|your dose|consult us)\b/i;

export function guardProblem(text: string, inputs: string): string | null {
  // A verdict word is allowed only inside a phrase the checks themselves used ("Missing records do
  // not establish fraud"); a new one ("this is a scam") is not.
  const verdict = VERDICT.exec(text);
  if (verdict) {
    const phrase = text.slice(0, verdict.index + verdict[0].length).toLowerCase().split(/\s+/).slice(-4).join(" ");
    if (!inputs.toLowerCase().includes(phrase)) return "gives a verdict";
  }
  if (ADVICE.test(text)) return "gives personal advice";
  if (/https?:\/\/|www\./i.test(text)) return "contains a link";
  const known = new Set(inputs.match(/\d+(?:\.\d+)?/g) ?? []);
  const unknown = (text.match(/\d+(?:\.\d+)?/g) ?? []).filter((n) => !known.has(n));
  if (unknown.length) return `uses numbers not in the inputs (${unknown.slice(0, 3).join(", ")})`;
  return null;
}

/** Plain summary of an engine finding when no model rewrote it: its own first sentences. */
export function plainFallback(finding: CheckFinding): string {
  // Split at sentence ends only ("ClinicalTrials.gov" and "2.5 mg" stay whole).
  const sentences = finding.summary.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/);
  return sentences.slice(0, 2).join(" ").trim();
}

/**
 * Daily upper limits for adults (19+) set by the Food and Nutrition Board, as NIH's Office of
 * Dietary Supplements publishes them. Above the limit, harm becomes more likely; the limit covers
 * all sources combined. Only nutrients whose label amount maps cleanly to the limit are listed.
 */
const ODS = (sheet: string) => `https://ods.od.nih.gov/factsheets/${sheet}-Consumer/`;
export const NUTRIENT_LIMITS: { key: RegExp; name: string; mg: number; label: string; url: string; iuPerMg?: number }[] = [
  { key: /^vitamin d$/, name: "vitamin D", mg: 0.1, label: "100 mcg (4,000 IU)", url: ODS("VitaminD"), iuPerMg: 40_000 },
  { key: /^vitamin b6$|^pyridoxine/, name: "vitamin B6", mg: 100, label: "100 mg", url: ODS("VitaminB6") },
  { key: /^(niacin|vitamin b3|nicotinic acid)$/, name: "niacin", mg: 35, label: "35 mg", url: ODS("Niacin") },
  { key: /^zinc/, name: "zinc", mg: 40, label: "40 mg", url: ODS("Zinc") },
  { key: /^iron/, name: "iron", mg: 45, label: "45 mg", url: ODS("Iron") },
  { key: /^selenium/, name: "selenium", mg: 0.4, label: "400 mcg", url: ODS("Selenium") },
  { key: /^vitamin c$|^ascorbic acid$/, name: "vitamin C", mg: 2000, label: "2,000 mg", url: ODS("VitaminC") },
  { key: /^magnesium/, name: "magnesium (from supplements)", mg: 350, label: "350 mg", url: ODS("Magnesium") },
];

/** The largest amount a label string gives, in mg ("250 mcg (10,000 IU) or 50 mcg" → 0.25). */
export function largestMg(amount: string, iuPerMg?: number): number | null {
  const values = [...amount.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(mcg|µg|mg|g|iu)\b/gi)].map((m) => {
    const n = Number(m[1]!.replace(/,/g, ""));
    const unit = m[2]!.toLowerCase();
    return unit === "iu" ? (iuPerMg ? n / iuPerMg : null) : unit === "mcg" || unit === "µg" ? n / 1000 : unit === "g" ? n * 1000 : n;
  }).filter((v): v is number => v !== null);
  return values.length ? Math.max(...values) : null;
}

/** Ingredients listed above an adult daily upper limit in one serving. */
export function nutrientAlerts(actives: { name: string; key: string; amount?: string }[]): { text: string; name: string; url: string }[] {
  const out: { text: string; name: string; url: string }[] = [];
  for (const a of actives) {
    const limit = NUTRIENT_LIMITS.find((l) => l.key.test(a.key));
    if (!limit || !a.amount) continue;
    const mg = largestMg(a.amount, limit.iuPerMg);
    if (mg === null || mg <= limit.mg) continue;
    const times = mg / limit.mg;
    out.push({
      name: limit.name,
      url: limit.url,
      text: `The brand lists ${a.amount.replace(/\s*\(the brand's pages differ\)/, "")} of ${limit.name} per serving${/ or /.test(a.amount) ? " on one of its pages" : ""}. That is ${times >= 2 ? `about ${Math.round(times * 10) / 10} times` : "above"} the ${limit.label} daily upper limit NIH sets for adults, counting all sources.`,
    });
  }
  return out;
}
