// Conservative vocabulary ported from evidence/claim_extractor.py (PR #13).
// Unknown terms deliberately abstain. Product/brand names are never inputs.
const ingredients: string[] = ["berberine", "ashwagandha", "curcumin", "turmeric", "resveratrol", "coq10", "coenzyme q10", "melatonin", "cbd", "cannabidiol", "collagen", "apple cider vinegar", "green tea extract", "echinacea", "elderberry", "glucosamine", "chondroitin", "cinnamon", "garcinia cambogia", "carnosine", "glutathione", "quercetin", "magnesium", "zinc", "vitamin d", "vitamin c", "omega-3", "fish oil", "probiotics", "creatine", "ginkgo biloba", "st johns wort", "saw palmetto", "lion's mane", "reishi", "cordyceps", "apoaequorin"];
const conditions: string[] = ["flu", "influenza", "weight loss", "obesity", "overweight", "belly fat", "diabetes", "type 2 diabetes", "prediabetes", "insulin resistance", "hypertension", "high blood pressure", "cholesterol", "cardiovascular disease", "arthritis", "joint pain", "inflammation", "cancer", "alzheimer", "dementia", "memory loss", "brain fog", "anxiety", "depression", "insomnia", "sleep apnea", "fatigue", "hair loss", "skin aging", "wrinkles", "neuropathy", "erectile dysfunction", "gut health", "ibs"];
const synonyms: Record<string, string[]> = {"belly fat": ["visceral fat", "obesity", "adipose tissue", "weight loss"], "melts fat": ["weight loss", "lipid metabolism", "adiposity"], "burns fat": ["fat oxidation", "thermogenesis", "weight reduction"], "brain fog": ["cognitive function", "mental fatigue", "attention"], "clears arteries": ["atherosclerosis", "arterial stiffness", "cardiovascular"], "gut health": ["gastrointestinal microbiome", "gut microbiota", "digestive"], "joint pain": ["osteoarthritis", "arthralgia", "joint stiffness"], "skin aging": ["skin elasticity", "dermal collagen", "photoaging"], "lowers blood sugar": ["glycemic control", "insulin sensitivity", "glucose metabolism"], "kills cancer cells": ["antineoplastic", "cytotoxicity in vitro", "tumor apoptosis"]};
export const NO_BIOMEDICAL_ENTITY = 'no biomedical entity identified; literature retrieval not applicable';
export const BACKGROUND_LITERATURE = 'background literature, not direct evidence for this product';

// A declared product name may join the query only as a [Title/Abstract]
// disjunct ALONGSIDE a recognized ingredient - never alone, never as the
// only term (a brand-only query is how irrelevant products pulled unrelated
// literature). Junk, empty and vocabulary-term names are dropped.
function cleanProductName(name?: string): string | undefined {
  const n = (name ?? '').trim().replace(/\s+/g, ' ');
  if (n.length < 3 || n.length > 50 || !/[a-z]/i.test(n)) return undefined;
  if (/["\\]/.test(n)) return undefined;
  const lower = n.toLowerCase();
  if (ingredients.includes(lower) || conditions.includes(lower) || synonyms[lower]) return undefined;
  return n;
}

export function literatureQuery(claimText: string, productName?: string): { query?: string; background: boolean } {
  const text = claimText.toLowerCase();
  const contains = (term: string) => {
    // Vocabulary entries contain only letters, digits, spaces, apostrophes and hyphens.
    return new RegExp(String.raw`\b${term}\b`, 'i').test(text);
  };
  const ingredient = ingredients.find(contains);
  // Only recognized biomedical outcomes qualify, never arbitrary action-verb text.
  const condition = conditions.find(contains) ?? Object.keys(synonyms).find(contains);
  const target = condition ? (synonyms[condition]?.slice(0, 3).join(' OR ') ?? condition) : undefined;
  if (ingredient) {
    const core = target ? `${ingredient} AND (${target})` : ingredient;
    const product = cleanProductName(productName);
    return { query: product ? `"${product}"[Title/Abstract] OR (${core})` : core, background: false };
  }
  if (target) return { query: `(${target}) dietary supplement clinical trial`, background: true };
  return { background: false };
}
