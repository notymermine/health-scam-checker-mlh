// @vitest-environment node
// Criterion 2 (complaints/recalls): abstention paths, recall-hit mapping, the
// food/supplement enforcement coverage addition, and the rule that absence of
// records is never a clearance.
import { describe, it, expect } from 'vitest';
import { checkRecalls } from '../server/recalls.mjs';

function fakeFetch(routes) {
  return async url => {
    for (const [match, response] of routes) {
      if (String(url).includes(match)) {
        if (response === 'error') return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => JSON.parse(response) };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

const noRecords = fakeFetch([]);

describe('checkRecalls', () => {
  it('abstains offline without calling any source', async () => {
    const { finding, label } = await checkRecalls('DemoDrug', { live: false });
    expect(finding.status).toBe('insufficient_evidence');
    expect(label).toMatch(/^offline/);
  });

  it('reports no matching records as lookup-complete, never verified safety', async () => {
    const { finding } = await checkRecalls('DemoDrug', { live: true, fetch: noRecords });
    expect(finding.status).toBe('not_verified');
    expect(finding.summary).toMatch(/lookup complete/i);
    expect(finding.summary).toMatch(/does not verify/i);
    expect(finding.summary).toMatch(/no FDA recall enforcement records/i);
    expect(finding.limitations.join(' ')).toMatch(/not a clearance/i);
  });

  it('names the datasets that ran so coverage is explicit', async () => {
    const { finding, label } = await checkRecalls('DemoDrug', { live: true, fetch: noRecords });
    expect(finding.summary).toMatch(/drug \(brand-name\)/);
    expect(finding.summary).toMatch(/food\/supplement \(product-description text\)/);
    expect(label).toMatch(/drug\+food enforcement/);
  });

  it('flags matching recall records as a concern with the reason excerpt', async () => {
    const fetch = fakeFetch([
      ['drug/enforcement.json', JSON.stringify({ results: [{ reason_for_recall: 'Undeclared ingredient found in testing.' }] })],
      ['event.json', JSON.stringify({ meta: { results: { total: 42 } }, results: [] })],
    ]);
    const { finding } = await checkRecalls('DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('concern');
    expect(finding.summary).toMatch(/Undeclared ingredient/);
    expect(finding.limitations.join(' ')).toMatch(/42 adverse-event report/);
  });

  it('flags food/supplement enforcement hits and labels the weaker text match', async () => {
    const fetch = fakeFetch([
      ['food/enforcement.json', JSON.stringify({ results: [{ reason_for_recall: 'Undeclared sibutramine.', product_description: 'DemoDrug capsules, dietary supplement.', recalling_firm: 'Acme Labs', classification: 'Class II' }] })],
    ]);
    const { finding, label } = await checkRecalls('DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('concern');
    expect(finding.summary).toMatch(/food\/supplement description text/);
    expect(finding.summary).toMatch(/Undeclared sibutramine/);
    expect(finding.limitations.join(' ')).toMatch(/no standardized brand-name field/);
    expect(finding.evidence.map(e => e.sourceId)).toContain('openFDA-food-enforcement');
    expect(label).toMatch(/food\/supplement text match/);
  });

  it('abstains when the recall lookups fail instead of implying no records exist', async () => {
    const fetch = fakeFetch([['enforcement.json', 'error'], ['event.json', 'error']]);
    const { finding, label } = await checkRecalls('DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('insufficient_evidence');
    expect(finding.limitations.join(' ')).toMatch(/does not establish that no records exist/i);
    expect(label).toMatch(/abstained/);
  });

  it('says which dataset was unavailable instead of claiming full coverage', async () => {
    const fetch = fakeFetch([['food/enforcement.json', 'error']]);
    const { finding } = await checkRecalls('DemoDrug', { live: true, fetch });
    expect(finding.status).toBe('not_verified');
    expect(finding.summary).not.toMatch(/food\/supplement \(product-description text\)/);
    expect(finding.limitations.join(' ')).toMatch(/food\/supplement recall enforcement lookup unavailable/);
  });
});
