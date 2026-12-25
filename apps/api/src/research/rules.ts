// Rule-based extraction for the facts that legal text states in fixed wording.
// Rules run before the model and their quotes are exact by construction, so the
// maker and the category don't depend on how a model reads a long prompt.
import type { Cited } from "./extract.ts";
import type { RankedPage } from "./search.ts";

const SUFFIX = String.raw`(?:Inc|LLC|L\.L\.C|Ltd|Corp|Corporation|Co|Company|Limited|GmbH|PLC)\.?`;
const COMPANY = String.raw`([A-Z][A-Za-z0-9&'.\- ]{1,50}?,?\s${SUFFIX})`;

const MAKER_PATTERNS: { re: RegExp; role: string }[] = [
  { re: new RegExp(String.raw`(?:owned and operated|operated|owned)\s+by\s+${COMPANY}`, "g"), role: "owner" },
  { re: new RegExp(String.raw`${COMPANY}\s+and its (?:wholly[- ]owned )?subsidiaries`, "g"), role: "owner" },
  { re: new RegExp(String.raw`manufactured\s+(?:for|by)\s*:?\s*${COMPANY}`, "gi"), role: "manufacturer" },
  { re: new RegExp(String.raw`distributed\s+by\s*:?\s*${COMPANY}`, "gi"), role: "distributor" },
  { re: new RegExp(String.raw`\((${"[A-Z][A-Za-z0-9&'.\\- ]{1,50}?,?\\s" + SUFFIX})\)`, "g"), role: "owner" },
  // Site footers: "This site is published by Kenvue Brands LLC., which is solely responsible…"
  { re: new RegExp(String.raw`(?:site|website) is (?:published|operated|owned|maintained) by\s+${COMPANY}`, "gi"), role: "owner" },
  // "© Kenvue Brands LLC 2026" or "© 2026 Kenvue Brands LLC" (a company with a suffix only).
  { re: new RegExp(String.raw`(?:©|\(c\)|Copyright)\s*(?:\d{4}\s*)?${COMPANY}`, "g"), role: "owner" },
  // "© Copyright 2026 Jupiter Nutrition - Making Wellness Easy": the name before the dash. The
  // brand itself ("© 2026 Ferris Wheel") is filtered out later as not a company.
  { re: /©\s*(?:Copyright\s*)?(?:\d{4}\s+)([A-Z][A-Za-z0-9&']+(?: [A-Z][A-Za-z0-9&']+){0,3})\s*(?:[-–|]|All Rights|\.)/g, role: "owner" },
];

/** A Drug Facts panel: "Active ingredient (in each caplet) … Acetaminophen 500 mg … Purpose". */
const DRUG_FACTS = /Active ingredients?\s*\((?:in )?(?:each|per)[^)]{0,40}\)([\s\S]{0,400}?)(?=\bUses?\b|\bWarnings?\b|$)/gi;
const DRUG_ROW = /([A-Za-z][A-Za-z0-9,\- ]{2,60}?)\s+(\d+(?:\.\d+)?\s*(?:mg|mcg|g|%))/g;

const words = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The page's title, address or opening names the variant (any page counts when there is none). */
function aboutVariant(page: RankedPage, variant: string | null): boolean {
  if (!variant) return true;
  return ` ${words(`${page.title} ${page.url} ${page.text.slice(0, 600)}`)} `.includes(` ${words(variant)} `);
}

/** Active ingredients and their strengths from a Drug Facts panel, word for word. */
export function drugFactsActives(page: RankedPage): Cited[] {
  const out: Cited[] = [];
  for (const panel of page.text.matchAll(DRUG_FACTS)) {
    for (const row of panel[1]!.matchAll(DRUG_ROW)) {
      const name = row[1]!.trim();
      if (/^(purpose|each|in each)$/i.test(name)) continue;
      out.push({ value: name, amount: row[2]!.replace(/\s+/g, " "), source: page.id, quote: row[0].trim() });
    }
  }
  return out;
}

const CATEGORY_PATTERNS: RegExp[] = [
  /[^.\n]{0,80}\bare dietary supplements?\b[^.\n]{0,80}/i,
  /[^.\n]{0,40}\bdietary supplement\b[^.\n]{0,60}/i,
  /These statements have not been evaluated by the (?:U\.?S\.? )?Food (?:and|&) Drug Administration/i,
];

const LIST = /\b(active ingredients|other ingredients|inactive ingredients|ingredients)\s*:\s*([^\n]{3,600})/gi;

/**
 * "Active ingredients: Proprietary Blend: Kanna Extract, Hydro Caffeine, …, Vitamins B1, B2, and B12."
 * → one item per ingredient, with "Vitamins B1, B2, and B12" expanded to Vitamin B1, B2, B12.
 */
export function splitIngredientList(list: string): string[] {
  const body = list.replace(/^[^:]*\bblend\s*:\s*/i, "").replace(/\.\s*$/, "").split(/\.\s+(?=[A-Z])/)[0]!;
  const parts = body.split(/,|;|\band\b/).map((p) => p.trim().replace(/^and\s+/i, "")).filter(Boolean);
  const out: string[] = [];
  let vitaminRun = false;
  for (const part of parts) {
    if (/^vitamins\s+/i.test(part)) {
      vitaminRun = true;
      out.push(`Vitamin ${part.replace(/^vitamins\s+/i, "")}`);
    } else if (vitaminRun && /^[A-K]\d{0,2}$/.test(part)) {
      out.push(`Vitamin ${part}`);
    } else {
      vitaminRun = false;
      if (part.length <= 60 && /\p{L}{2}/u.test(part)) out.push(part);
    }
  }
  return out;
}

/** Ingredient lists printed on the brand's own pages, word for word. */
function ingredientRules(page: RankedPage): { active: Cited[]; other: Cited[] } {
  const active: Cited[] = [];
  const other: Cited[] = [];
  const lists = [...page.text.matchAll(LIST)];
  const hasActive = lists.some((m) => /active/i.test(m[1]!));
  for (const match of lists) {
    const kind = match[1]!.toLowerCase();
    if (kind === "ingredients" && hasActive) continue;
    const target = /other|inactive/.test(kind) ? other : active;
    const quote = match[0].trim().slice(0, 600);
    for (const value of splitIngredientList(match[2]!)) target.push({ value, source: page.id, quote });
  }
  return { active, other };
}

/**
 * Makers, the declared category and ingredient lists, from official pages only (the brand speaking
 * for itself). With a variant ("Extra Strength"), Drug Facts are read only from pages about that
 * variant: a sibling's panel (Regular Strength, 325 mg) would give the wrong dose.
 */
export function ruleFacts(pages: RankedPage[], variant: string | null = null): { maker: Cited[]; category: Cited[]; active_ingredients: Cited[]; other_ingredients: Cited[] } {
  const maker: Cited[] = [];
  const category: Cited[] = [];
  const active_ingredients: Cited[] = [];
  const other_ingredients: Cited[] = [];
  for (const page of pages.filter((p) => p.kept && p.cls === "official")) {
    for (const { re, role } of MAKER_PATTERNS) {
      for (const match of page.text.matchAll(re)) {
        // "Kenvue Brands LLC." at a sentence end: the period is the sentence's, not the name's.
        const value = match[1]!.replace(/^(the|by)\s+/i, "").replace(/\s+/g, " ").trim().replace(/\b(LLC|Ltd|PLC|GmbH)\.$/i, "$1");
        if (value.length < 4 || /^(this|our|the) /i.test(value)) continue;
        maker.push({ value, role, source: page.id, quote: match[0].trim().slice(0, 200) });
      }
    }
    for (const re of CATEGORY_PATTERNS) {
      const match = re.exec(page.text);
      if (match) {
        category.push({ value: "dietary_supplement", source: page.id, quote: match[0].trim().slice(0, 200) });
        break;
      }
    }
    if (!/polic|terms|privacy|about|contact/i.test(page.url)) {
      const lists = ingredientRules(page);
      active_ingredients.push(...lists.active, ...(aboutVariant(page, variant) ? drugFactsActives(page) : []));
      other_ingredients.push(...lists.other);
    }
  }
  // NIH's supplement label database copies the label, including who distributes it.
  for (const page of pages.filter((p) => p.kept && /(^|\.)dsld\.od\.nih\.gov$/.test(p.domain))) {
    for (const { re, role } of MAKER_PATTERNS.filter((m) => m.role !== "owner")) {
      for (const match of page.text.matchAll(re)) {
        const value = match[1]!.replace(/\s+/g, " ").trim().replace(/\b(LLC|Ltd|PLC|GmbH)\.$/i, "$1");
        if (value.length >= 4) maker.push({ value, role, source: page.id, quote: match[0].trim().slice(0, 200) });
      }
    }
  }
  // The FDA-hosted label (DailyMed) is as authoritative as the brand for a drug's actives.
  for (const page of pages.filter((p) => p.kept && /(^|\.)dailymed\.nlm\.nih\.gov$/.test(p.domain) && aboutVariant(p, variant))) {
    active_ingredients.push(...drugFactsActives(page));
  }
  return { maker, category, active_ingredients, other_ingredients };
}
