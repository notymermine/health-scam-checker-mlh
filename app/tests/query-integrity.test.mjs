// @vitest-environment node
import { it, expect, vi } from 'vitest';
import { clinicalEvidence } from '../server/verify.mjs';

it('Ferris-wheel advertising skips literature entirely and honestly abstains', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ esearchresult: { idlist: [], count: '0' } })));
  const result = await clinicalEvidence('Ride the giant Ferris wheel downtown, tickets $12', 'Ferris Wheel', { live: true, fetch });
  expect(fetch).not.toHaveBeenCalled();
  expect(result.label).toBe('no biomedical entity identified; literature retrieval not applicable');
  expect(result.finding.status).toBe('insufficient_evidence');
  expect(result.finding.evidence).toEqual([]);
  expect(result.finding.limitations.join(' ')).not.toMatch(/search performed/i);
});

const fixtureFetch = (calls) => async url => {
  calls.push(new URL(url));
  if (new URL(url).pathname.endsWith('esearch.fcgi')) return new Response(JSON.stringify({ esearchresult: { idlist: ['18178771'], count: '1' } }));
  const { readFile } = await import('node:fs/promises');
  const filename = new URL(url).pathname.endsWith('esummary.fcgi') ? 'summary.json' : 'pubmed.xml';
  return new Response(await readFile(new URL('../packages/medical-evidence/test/fixtures/' + filename, import.meta.url), 'utf8'));
};

it('named product with ingredient queries ingredient AND product tiab disjunct with relevance sort', async () => {
  const calls = [];
  const result = await clinicalEvidence('Contains apoaequorin for memory loss', 'Prevagen', { live: true, fetch: fixtureFetch(calls) });
  expect(calls).toHaveLength(3);
  expect(calls[0].searchParams.get('term')).toBe('"Prevagen"[Title/Abstract] OR (apoaequorin AND (memory loss))');
  expect(calls[0].searchParams.get('sort')).toBe('relevance');
  expect(result.label).toMatch(/1 record/);
  expect(result.finding.status).toBe('insufficient_evidence');
});

it('ingredient without a product name never invents a disjunct', async () => {
  const calls = [];
  const result = await clinicalEvidence('Contains apoaequorin for memory loss', undefined, { live: true, fetch: fixtureFetch(calls) });
  expect(calls).toHaveLength(3);
  expect(calls[0].searchParams.get('term')).toBe('apoaequorin AND (memory loss)');
  expect(result.finding.status).toBe('insufficient_evidence');
});

it('junk or vocabulary-term product names are dropped from the query', async () => {
  const calls = [];
  await clinicalEvidence('Contains apoaequorin for memory loss', '!!!', { live: true, fetch: fixtureFetch(calls) });
  expect(calls[0].searchParams.get('term')).toBe('apoaequorin AND (memory loss)');
  const calls2 = [];
  await clinicalEvidence('Contains apoaequorin for memory loss', 'Apoaequorin', { live: true, fetch: fixtureFetch(calls2) });
  expect(calls2[0].searchParams.get('term')).toBe('apoaequorin AND (memory loss)');
});

it('condition-only retrieval is background literature even when a brand is provided', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ esearchresult: { idlist: [], count: '0' } })));
  const result = await clinicalEvidence('Helps with insomnia', 'UnknownBrand', { live: true, fetch });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get('term')).toBe('(insomnia) dietary supplement clinical trial');
  expect(result.finding.limitations).toContain('background literature, not direct evidence for this product');
  expect(result.finding.status).toBe('insufficient_evidence');
});

it('brand alone never supplies a query, including when brand resembles an ingredient', async () => {
  const fetch = vi.fn();
  const result = await clinicalEvidence('Buy now for $12', 'Apoaequorin', { live: true, fetch });
  expect(fetch).not.toHaveBeenCalled();
  expect(result.finding.status).toBe('insufficient_evidence');
});

it('retrieval failure abstains and retains background provenance', async () => {
  const fetch = vi.fn(async () => { throw new Error('offline'); });
  const result = await clinicalEvidence('Helps insomnia', 'UnknownBrand', { live: true, fetch });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.finding.status).toBe('insufficient_evidence');
  expect(result.finding.evidence).toEqual([]);
  expect(result.finding.limitations).toContain('background literature, not direct evidence for this product');
  expect(result.finding.limitations.join(' ')).toMatch(/PubMed unavailable/);
});
