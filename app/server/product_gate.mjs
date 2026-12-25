// Front gate: decide whether a scan plausibly names a health product or
// health claim BEFORE running any check. A scan that is not about a health
// product (a ride, a shoe ad, a restaurant) must not receive a clinical
// review; the honest outcome is to stop and ask for a clearer label.
//
// Identification is deterministic and free: recognized biomedical vocabulary
// (shared with literature retrieval) or health-product signal words in the
// product name or claim text. No network. A genuine product whose label
// carries none of these falls through to the same "ask for a clearer label"
// outcome, which is the directed behavior - but the gate never issues a
// verdict about the product itself.
import { literatureQuery } from '../packages/medical-evidence/dist/medical/claim-query.js';

// Signal words for health products/claims. Deliberately ordinary words a
// supplement or OTC label would carry; not evidence of anything by itself.
const SIGNALS = [
  'supplement', 'vitamin', 'capsule', 'tablet', 'pill', 'gummy', 'gummies',
  'tincture', 'drops', 'powder', 'cream', 'serum', 'ointment', 'patch',
  'clinically', 'clinical trial', 'fda', 'cure', 'cures', 'treat', 'treats',
  'treatment', 'heal', 'heals', 'relief', 'relieve', 'relieves', 'therapy',
  'dose', 'dosage', 'drug', 'medicine', 'medication', 'herbal', 'remedy',
  'probiotic', 'prebiotic', 'collagen', 'protein', 'immune', 'immunity',
  'detox', 'cleanse', 'weight loss', 'fat burner', 'memory', 'focus',
  'blood sugar', 'blood pressure', 'cholesterol', 'joint', 'pain',
  'sleep aid', 'energy boost', 'libido', 'testosterone', 'hormone',
  'anti-aging', 'antiaging', 'wrinkle', 'hair growth', 'doctor recommended',
  'pharmacist recommended', 'mg', 'mcg', 'iu',
];

const norm = s => (s ?? '').normalize('NFKC').toLowerCase();

export function identifyHealthProduct(claimText, productName) {
  const text = norm(claimText);
  const name = norm(productName);
  // Recognized biomedical entity or outcome in the claim text identifies a
  // health claim directly (same vocabulary the literature path trusts).
  const plan = literatureQuery(claimText ?? '');
  if (plan.query) return { identified: true, via: 'biomedical vocabulary' };
  // A product name that is itself recognized biomedical vocabulary (for
  // example a supplement substance such as melatonin) identifies the scan
  // even when the claim text carries no health claim.
  const namePlan = productName ? literatureQuery(productName) : { query: null };
  if (namePlan.query) return { identified: true, via: 'biomedical vocabulary (product name)' };
  const hay = `${name} ${text}`;
  const hit = SIGNALS.find(s => new RegExp(String.raw`\b${s}\b`, 'i').test(hay));
  if (hit) return { identified: true, via: `signal word "${hit}"` };
  return { identified: false };
}

export const GATE_LABEL = 'no health product identified; checks not run - rescan with a clearer product label';
export const GATE_SUMMARY = 'This scan does not look like a health product or health claim, so no credibility, recall, or clinical checks were run. If you are scanning a supplement, drug, or other health product, rescan with a clearer photo so the product name and label are clearly visible.';
