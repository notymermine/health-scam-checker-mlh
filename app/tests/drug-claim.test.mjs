// @vitest-environment node
// Drug-claim vs FDA-approved-labeling comparison: approval binding, abstention
// paths, and the strict rule that label text without an approval record is
// never treated as approved labeling.
import { describe, it, expect } from 'vitest';
import { checkDrugClaim } from '../server/drug_claim.mjs';

const drugsfdaBody = appNumbers => JSON.stringify({
  results: appNumbers.map(n => ({ application_number: n, products: [{ brand_name: 'DemoDrug', product_number: '001', marketing_status: 'Prescription' }] })),
});
const labelBody = indications => JSON.stringify({ results: [{ openfda: { application_number: ['NDA000001' ] }, indications_and_usage: [indications] }] });

function fakeFetch(routes) {
  return async url => {
    for (const [match, response] of routes) {
      if (String(url).includes(match)) {
        if (response instanceof Error) return { ok: false, status: 500, json: async () => { throw response; } };
        return { ok: true, status: 200, json: async () => JSON.parse(response) };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

describe('checkDrugClaim', () => {
  it('abstains offline without calling any source', async () => {
    const { finding, label } = await checkDrugClaim('DemoDrug cures flu', 'DemoDrug', { live: false });
    expect(finding.status).toBe('insufficient_evidence');
    expect(label).toMatch(/^offline/);
  });

  it('no approval record -> not_verified, and label text is NOT treated as approval', async () => {
    const fetch = fakeFetch([['drugsfda.json', JSON.stringify({ results: [] })]]);
    const { finding } = await checkDrugClaim('DemoDrug cures flu', 'DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('not_verified');
    expect(finding.summary).toMatch(/no approved labeling to compare/i);
    expect(finding.limitations.join(' ')).toMatch(/not FDA approval/);
  });

  it('ambiguous applications -> not_verified', async () => {
    const fetch = fakeFetch([['drugsfda.json', drugsfdaBody(['NDA000001', 'NDA000002'])]]);
    const { finding } = await checkDrugClaim('DemoDrug cures flu', 'DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('not_verified');
    expect(finding.summary).toMatch(/Multiple Drugs@FDA applications/);
  });

  it('approved + claimed term in approved labeling -> verified, bound to the application number', async () => {
    const fetch = fakeFetch([
      ['drugsfda.json', drugsfdaBody(['NDA000001'])],
      ['label.json', labelBody('DemoDrug is indicated for the treatment of influenza in adults.')],
    ]);
    const { finding, label } = await checkDrugClaim('DemoDrug treats influenza', 'DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('verified');
    expect(finding.summary).toContain('NDA000001');
    expect(finding.summary).toMatch(/influenza/);
    expect(label).toContain('NDA000001');
  });

  it('approved + no claimed term in approved labeling -> concern, not a fraud verdict', async () => {
    const fetch = fakeFetch([
      ['drugsfda.json', drugsfdaBody(['NDA000001'])],
      ['label.json', labelBody('DemoDrug is indicated for the treatment of hypertension.')],
    ]);
    const { finding } = await checkDrugClaim('DemoDrug cures influenza overnight', 'DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('concern');
    expect(finding.limitations.join(' ')).toMatch(/not a legal conclusion/);
  });

  it('approval found but label unavailable -> insufficient_evidence (abstain)', async () => {
    const fetch = fakeFetch([
      ['drugsfda.json', drugsfdaBody(['NDA000001'])],
      ['label.json', new Error('boom')],
    ]);
    const { finding } = await checkDrugClaim('DemoDrug cures flu', 'DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('insufficient_evidence');
  });

  it('drugsfda failure -> abstains without claiming absence of approval', async () => {
    const fetch = fakeFetch([['drugsfda.json', new Error('upstream down')]]);
    const { finding } = await checkDrugClaim('DemoDrug cures flu', 'DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('insufficient_evidence');
    expect(finding.limitations.join(' ')).toMatch(/does not establish/);
  });
});
