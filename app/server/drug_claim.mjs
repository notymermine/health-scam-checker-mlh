// Drug-claim vs FDA-approved-labeling comparison ("target drug" pivot).
//
// Semantics (strict):
// - Approval comes ONLY from Drugs@FDA via openFDA drug/drugsfda.json. An NDC
//   listing or a drug label record alone is NOT approval.
// - "Approved labeling" means a drug/label.json record bound to the matched
//   application number. For products without a matching approval record we
//   never treat label text as approved labeling - we abstain instead.
// - The comparison is textual: condition terms in the ad claim are matched
//   against the approved indications. It never produces a fraud verdict and
//   never a clearance.
import { timestamp } from '../packages/medical-evidence/dist/medical/http.js';
import { fetchOpenFda } from './openfda_http.mjs';

const DRUGSFDA = 'https://api.fda.gov/drug/drugsfda.json';
const LABEL = 'https://api.fda.gov/drug/label.json';

const STOPWORDS = new Set(('a an the and or of to in for with without by on at is are was were be been being it its this that these those ' +
  'cure cures cured treat treats treated treatment prevent prevents prevention heal heals fix fixes miracle proven clinically doctors hate ' +
  'fda approved approval drug pills pill capsule capsules tablet tablets supplement supplements product products use used using get your you').split(' '));

const norm = s => (s ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const tokens = s => new Set(norm(s).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOPWORDS.has(w)));

function finding(status, summary, evidence, limitations) {
  return { status, summary, evidence, limitations };
}

// checkDrugClaim(claimText, productName, { live, fetch }) -> { finding, label }
export async function checkDrugClaim(claimText, productName, options = {}) {
  if (!options.live) {
    return {
      finding: finding('insufficient_evidence',
        'Approved-labeling comparison was not run: live FDA lookups are disabled in this deployment.',
        [], ['Enable live lookups to compare the advertised use against Drugs@FDA approval records and approved labeling; an absent comparison establishes nothing about the claim.']),
      label: 'offline: no live Drugs@FDA/label comparison in this deployment',
    };
  }
  const name = norm(productName ?? '');
  const get = (url) => fetchOpenFda(url, { fetch: options.fetch });
  const now = { now: () => new Date() };

  // 1. Approval record from Drugs@FDA only.
  let approvals;
  const approvalsUrl = `${DRUGSFDA}?search=products.brand_name:"${encodeURIComponent(name)}"&limit=5`;
  try {
    const res = await get(approvalsUrl);
    if (res.status === 404) throw Object.assign(new Error('openFDA 404: no matching records'), { code: 404 });
    if (!res.ok) throw new Error('openFDA lookup failed (status ' + res.status + ')');
    const data = await res.json();
    approvals = [];
    for (const r of data.results ?? []) {
      for (const p of r.products ?? []) {
        if (norm(p.brand_name) === name) approvals.push({ application_number: r.application_number, product_number: p.product_number, marketing_status: p.marketing_status });
      }
    }
  } catch (error) {
    const notFound = error?.code === 404;
    if (notFound) {
      approvals = [];
    } else {
      return {
        finding: finding('insufficient_evidence',
          'Drugs@FDA lookup failed; no approved-labeling comparison was possible.',
          [], ['Retrieval failure does not establish that no approval record exists.', String(error?.message ?? error).slice(0, 160)]),
        label: 'live Drugs@FDA query failed; abstained',
      };
    }
  }

  const appNumbers = [...new Set(approvals.map(a => a.application_number))];
  const approvalEvidence = [{ sourceId: 'openFDA-drugsfda', sourceUrl: approvalsUrl, excerpt: `${appNumbers.length} matching application(s) for "${name}".`, retrievedAt: timestamp(now) }];

  if (appNumbers.length === 0) {
    return {
      finding: finding('not_verified',
        `No Drugs@FDA approval record matched "${name}", so there is no approved labeling to compare the claim against.`,
        approvalEvidence,
        ['An NDC listing or a drug label record alone is not FDA approval.', 'A missing approval record does not establish that a product is fraudulent; dataset coverage and name matching are limited.', 'Supplements and unapproved drugs have no FDA-approved indications to compare against.']),
      label: 'live Drugs@FDA query (0 approval records; comparison abstained)',
    };
  }
  if (appNumbers.length > 1) {
    return {
      finding: finding('not_verified',
        `Multiple Drugs@FDA applications match "${name}"; narrow the product identity before any labeling comparison.`,
        approvalEvidence,
        ['Conflicting or multiple approval records; supply manufacturer or application number.', 'Record matching does not verify the physical product in the ad.']),
      label: `live Drugs@FDA query (${appNumbers.length} applications; ambiguous, abstained)`,
    };
  }

  // 2. Approved labeling bound to that application number.
  const app = appNumbers[0];
  const labelUrl = `${LABEL}?search=openfda.application_number:"${encodeURIComponent(app)}"&limit=1`;
  let indications = '';
  try {
    const res = await get(labelUrl);
    if (!res.ok) throw new Error('openFDA label lookup failed (status ' + res.status + ')');
    const data = await res.json();
    indications = (data.results?.[0]?.indications_and_usage ?? []).join(' ');
  } catch (error) {
    return {
      finding: finding('insufficient_evidence',
        `Approval record ${app} found, but its approved labeling could not be retrieved; no comparison was possible.`,
        approvalEvidence,
        ['Missing labeling does not establish that the advertised use is unapproved.', String(error?.message ?? error).slice(0, 160)]),
      label: `live Drugs@FDA + label query (label unavailable for ${app}; abstained)`,
    };
  }
  if (!indications.trim()) {
    return {
      finding: finding('insufficient_evidence',
        `Approval record ${app} found, but its labeling carries no indications text; no comparison was possible.`,
        [...approvalEvidence, { sourceId: 'openFDA-label', sourceUrl: labelUrl, excerpt: 'No indications_and_usage text on the bound label record.', retrievedAt: timestamp(now) }],
        ['Missing labeling does not establish that the advertised use is unapproved.']),
      label: `live Drugs@FDA + label query (no indications text for ${app}; abstained)`,
    };
  }

  // 3. Textual comparison of the advertised use against approved indications.
  // Product-name tokens are excluded: the drug's own name appearing in its
  // labeling says nothing about whether the advertised USE is approved.
  const nameTokens = tokens(name);
  const claimTerms = [...tokens(claimText)].filter(w => !nameTokens.has(w));
  const labelTerms = tokens(indications);
  const matched = claimTerms.filter(w => labelTerms.has(w));
  const unmatched = claimTerms.filter(w => !labelTerms.has(w));
  // Quote the actual labeling sentences the matched terms appear in, so a
  // "verified" result is grounded in visible source text, never in the mere
  // presence of an approval record or an unverifiable substring claim.
  const sentences = indications.split(/(?<=[.;])\s+/).map(x => x.trim()).filter(Boolean);
  const quoting = sentences.filter(sn => matched.some(w => new RegExp(`\\b${w}\\b`, 'i').test(sn))).slice(0, 2).map(x => x.slice(0, 300));
  const evidence = [...approvalEvidence, { sourceId: 'openFDA-label', sourceUrl: labelUrl, excerpt: quoting.length ? `Approved labeling for ${app}, quoted: "${quoting.join(' ... ')}"` : `Approved labeling for application ${app}; indications text compared against the advertised claim.`, retrievedAt: timestamp(now) }];
  const commonLimits = [
    'Token-overlap comparison against the approved labeling bound to the stated application number; shared words are not semantic equivalence and do not verify the physical product, the advertiser, or the specific ad.',
    'Uses outside approved labeling exist in medical practice; marketing an approved drug for an unapproved use is restricted, but this comparison is a signal, not a legal conclusion.',
  ];
  if (matched.length > 0 && quoting.length > 0) {
    return {
      finding: finding('verified',
        `The advertised use shares condition term(s) with the FDA-approved labeling for application ${app}: ${matched.slice(0, 6).join(', ')}. The matching labeling text is quoted in the evidence.`,
        evidence, [...commonLimits,
          unmatched.length ? `Claim term(s) NOT found in the approved labeling: ${unmatched.slice(0, 8).join(', ')} - those parts of the claim are unverified by this comparison.` : 'All extracted claim terms appear in the approved labeling (word-level match only).',
          'Appearance in approved labeling does not verify that the marketed product is the approved product.']),
      label: `live Drugs@FDA + approved-label comparison (application ${app}; quoted labeling evidence)`,
    };
  }
  if (matched.length > 0) {
    return {
      finding: finding('not_verified',
        `Claim term(s) ${matched.slice(0, 6).join(', ')} appear in the labeling token set for application ${app}, but the matching labeling sentence could not be quoted; the comparison is not relied on.`,
        evidence, [...commonLimits, 'Without the quoted labeling text, a token match is not treated as evidence of an approved use.']),
      label: `live Drugs@FDA + label query (${app}; match unquotable, abstained)`,
    };
  }
  return {
    finding: finding('concern',
      `No condition term from the advertised claim appears in the FDA-approved labeling for application ${app}.`,
      evidence, [...commonLimits, 'A mismatch does not prove the claim is false or the product fraudulent; name matching and dataset freshness are limited.']),
    label: `live Drugs@FDA + approved-label comparison (application ${app})`,
  };
}
