// Criterion 2: complaints and recalls for a named drug/product.
// Sources (openFDA, live only):
// - drug/enforcement.json: FDA recall enforcement records for drugs, matched
//   on the standardized brand name field. Hits are reported with the specific
//   product, recalling firm, classification and dates so a reader can judge
//   current applicability; a name match is not proof the scanned product is
//   the recalled one.
// - food/enforcement.json: FDA recall enforcement records for foods and
//   dietary supplements. That dataset has no standardized brand-name field,
//   so matching is a text search in the product description; hits are weaker
//   evidence than drug brand-name matches and are labeled as such.
// - drug/event.json (FAERS): adverse-event REPORT counts. FAERS reports are
//   unverified allegations, may contain duplicates, have no denominator, and
//   a count never sets the status by itself.
// Absence of recall records is never presented as a clearance.
import { timestamp } from '../packages/medical-evidence/dist/medical/http.js';
import { fetchOpenFda } from './openfda_http.mjs';

const ENFORCEMENT = 'https://api.fda.gov/drug/enforcement.json';
const FOOD_ENFORCEMENT = 'https://api.fda.gov/food/enforcement.json';
const FAERS = 'https://api.fda.gov/drug/event.json';

const norm = s => (s ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');

const FAERS_LIMITS = [
  'FAERS reports are unverified allegations by reporters; they may include duplicates, have no usage denominator, and do not establish causation. A report count is not an incidence rate and never sets the status by itself.',
  'Absence of recall records or reports is not a clearance; dataset coverage and name matching are limited, and food/supplement records match on description text rather than a standardized brand name.',
];

const FOOD_MATCH_LIMIT =
  'Food/supplement enforcement matches are text matches in product descriptions - that dataset has no standardized brand-name field - so confirm the product, firm and dates before drawing a conclusion.';

function describeRecall(r) {
  const bits = [];
  if (r.product_description) bits.push(`product: ${String(r.product_description).slice(0, 160)}`);
  if (r.recalling_firm) bits.push(`firm: ${r.recalling_firm}`);
  if (r.classification) bits.push(`class: ${r.classification}`);
  if (r.recall_initiation_date) bits.push(`initiated: ${r.recall_initiation_date}`);
  if (r.status) bits.push(`status: ${r.status}`);
  return bits.join('; ') || 'record details unavailable';
}

export async function checkRecalls(productName, options = {}) {
  if (!options.live) {
    return {
      finding: { status: 'insufficient_evidence', summary: 'Recall/complaint check was not run: live FDA lookups are disabled in this deployment.', evidence: [], limitations: ['Enable live lookups to check FDA recall enforcement records and adverse-event report counts; an absent check establishes nothing.'] },
      label: 'offline: no live recall/complaint lookup in this deployment',
    };
  }
  const name = norm(productName ?? '');
  const get = (url) => fetchOpenFda(url, { fetch: options.fetch });
  const now = { now: () => new Date() };
  const evidence = [];
  const failures = [];
  let recalls = null;
  let foodRecalls = null;
  let reports = null;

  const enforcementUrl = `${ENFORCEMENT}?search=openfda.brand_name:"${encodeURIComponent(name)}"&limit=5`;
  try {
    const res = await get(enforcementUrl);
    if (res.status === 404) throw Object.assign(new Error('openFDA 404: no matching records'), { code: 404 });
    if (!res.ok) throw new Error('openFDA lookup failed (status ' + res.status + ')');
    const data = await res.json();
    recalls = data.results ?? [];
    evidence.push({ sourceId: 'openFDA-enforcement', sourceUrl: enforcementUrl, excerpt: `${recalls.length} drug recall enforcement record(s) matched (showing up to 5).`, retrievedAt: timestamp(now) });
  } catch (error) {
    if (error?.code === 404) {
      recalls = [];
      evidence.push({ sourceId: 'openFDA-enforcement', sourceUrl: enforcementUrl, excerpt: 'No drug recall enforcement records matched.', retrievedAt: timestamp(now) });
    } else {
      failures.push('drug recall enforcement lookup unavailable');
    }
  }

  // Dietary supplements are recalled under the food enforcement dataset. It
  // has no standardized brand-name field, so match on the product description
  // text and label any hit as a weaker text match.
  const foodUrl = `${FOOD_ENFORCEMENT}?search=product_description:"${encodeURIComponent(name)}"&limit=5`;
  try {
    const res = await get(foodUrl);
    if (res.status === 404) throw Object.assign(new Error('openFDA 404: no matching records'), { code: 404 });
    if (!res.ok) throw new Error('openFDA lookup failed (status ' + res.status + ')');
    const data = await res.json();
    foodRecalls = data.results ?? [];
    evidence.push({ sourceId: 'openFDA-food-enforcement', sourceUrl: foodUrl, excerpt: `${foodRecalls.length} food/supplement recall enforcement record(s) matched on product-description text (showing up to 5).`, retrievedAt: timestamp(now) });
  } catch (error) {
    if (error?.code === 404) {
      foodRecalls = [];
      evidence.push({ sourceId: 'openFDA-food-enforcement', sourceUrl: foodUrl, excerpt: 'No food/supplement recall enforcement records matched.', retrievedAt: timestamp(now) });
    } else {
      failures.push('food/supplement recall enforcement lookup unavailable');
    }
  }

  const faersUrl = `${FAERS}?search=patient.drug.openfda.brand_name:"${encodeURIComponent(name)}"&limit=1`;
  try {
    const res = await get(faersUrl);
    if (res.status === 404) throw Object.assign(new Error('openFDA 404: no matching records'), { code: 404 });
    if (!res.ok) throw new Error('openFDA lookup failed (status ' + res.status + ')');
    const data = await res.json();
    reports = data.meta?.results?.total ?? 0;
    evidence.push({ sourceId: 'openFDA-faers', sourceUrl: faersUrl, excerpt: `${reports} adverse-event report(s) on record.`, retrievedAt: timestamp(now) });
  } catch (error) {
    if (error?.code === 404) {
      reports = 0;
      evidence.push({ sourceId: 'openFDA-faers', sourceUrl: faersUrl, excerpt: 'No adverse-event reports matched.', retrievedAt: timestamp(now) });
    } else {
      failures.push('adverse-event report lookup unavailable');
    }
  }

  const allRecalls = [...(recalls ?? []), ...(foodRecalls ?? [])];
  const foodHits = (foodRecalls ?? []).length;
  const countNote = `${allRecalls.length} recall record(s)${foodHits ? `, incl. ${foodHits} food/supplement text match(es)` : ''}${reports != null ? `, ${reports} report(s)` : ''}`;

  if (recalls == null && foodRecalls == null) {
    // Neither enforcement dataset responded: there is no recall coverage, and
    // a complaint count alone cannot establish anything.
    return { finding: { status: 'insufficient_evidence', summary: 'Recall enforcement lookups failed; no conclusion about recalls was possible.', evidence, limitations: ['Lookup failure does not establish that no records exist.', ...failures, ...(reports != null ? [`${reports} adverse-event report(s) on record (interpretation limits apply; count did not set this status).`] : [])] }, label: 'live recall/complaint query failed; abstained' };
  }
  if (allRecalls.length > 0) {
    const latest = allRecalls[0];
    return {
      finding: {
        status: 'concern',
        summary: `${allRecalls.length} FDA recall enforcement record(s) matched the name "${name}"${foodHits ? ` (${foodHits} via food/supplement description text)` : ''}. Most recent: ${(latest.reason_for_recall ?? 'reason not stated').slice(0, 200)} (${describeRecall(latest)}).`,
        evidence,
        limitations: [
          'A name match is not proof the scanned product is the recalled one; check the product, firm, lot and dates above for current applicability before drawing a conclusion.',
          ...(foodHits ? [FOOD_MATCH_LIMIT] : []),
          ...FAERS_LIMITS,
          ...(failures.length ? [`Partial results shown: ${failures.join('; ')}.`] : []),
          ...(reports != null ? [`${reports} adverse-event report(s) also on record (interpretation limits apply; count did not set this status).`] : []),
        ],
      },
      label: `live openFDA drug+food enforcement/FAERS query (${countNote})`,
    };
  }
  const datasetsRan = [];
  if (recalls != null) datasetsRan.push('drug (brand-name)');
  if (foodRecalls != null) datasetsRan.push('food/supplement (product-description text)');
  return {
    finding: { status: 'not_verified', summary: `Lookup complete: no FDA recall enforcement records matched "${name}" in the ${datasetsRan.join(' or ')} enforcement dataset(s)${reports != null ? `; ${reports} adverse-event report(s) on record (interpretation limits apply)` : ''}. This records only that the lookup ran - it does not verify the product's safety or the absence of complaints.`, evidence, limitations: [...FAERS_LIMITS, ...(failures.length ? [`Partial results shown: ${failures.join('; ')}.`] : [])] },
    label: `live openFDA drug+food enforcement/FAERS query (0 recall records${reports != null ? `, ${reports} report(s)` : ''})`,
  };
}
