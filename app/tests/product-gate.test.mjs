// @vitest-environment node
// Front gate: non-health scans stop with a clearer-label ask and run no
// checks; health products/claims pass through to the normal pipeline.
import { describe, it, expect, vi } from 'vitest';
import { verifyScan } from '../server/verify.mjs';

const claim = (text, productName) => ({ claimId: 'clm_t1', text, language: 'en', sourceType: 'text', ...(productName ? { productName } : {}) });
const env = { LIVE_LOOKUPS: '1' };

describe('product gate', () => {
  it('stops a non-health scan before any lookup and asks for a clearer label', async () => {
    const fetch = vi.fn();
    const result = await verifyScan({ claims: [claim('Ride the giant Ferris wheel downtown, tickets $12', 'Ferris Wheel')] }, env);
    // no clinical/recalls/regulatory checks ran
    expect(result.recallsCheck).toBeUndefined();
    expect(result.regulatoryCheck).toBeUndefined();
    expect(result.clinicalEvidenceCheck.status).toBe('insufficient_evidence');
    expect(result.clinicalEvidenceCheck.summary).toMatch(/clearer/i);
    expect(result.clinicalEvidenceCheck.summary).toMatch(/not look like a health product/i);
    expect(result.meta.productGate).toMatch(/no health product identified/);
    expect(result.meta.recalls).toBe('not run (no health product identified)');
  });

  it('passes a named product with a biomedical claim', async () => {
    const result = await verifyScan({ claims: [claim('Prevagen improves memory. The active ingredient apoaequorin is clinically tested.', 'Prevagen')] }, { LIVE_LOOKUPS: '0' });
    expect(result.meta.productGate).toBeUndefined();
    expect(result.clinicalEvidenceCheck).toBeDefined();
    expect(result.meta.medicalEvidence).not.toMatch(/no health product identified/);
  });

  it('passes a condition-only health claim', async () => {
    const result = await verifyScan({ claims: [claim('This powder cures diabetes naturally', 'VitaCure')] }, { LIVE_LOOKUPS: '0' });
    expect(result.meta.productGate).toBeUndefined();
  });

  it('passes a product whose label carries signal words even without vocabulary', async () => {
    const result = await verifyScan({ claims: [claim('Amazing new formula, buy two get one free', 'Zorblax Herbal Supplement capsules')] }, { LIVE_LOOKUPS: '0' });
    expect(result.meta.productGate).toBeUndefined();
  });

  it('still refuses patient identifiers before gating', async () => {
    await expect(verifyScan({ claims: [claim('Patient SSN 123-45-6789 seen today')] }, env)).rejects.toMatchObject({ statusCode: 400 });
  });
  it('passes a recognized health product name with no health claim (P2a)', async () => {
    const result = await verifyScan({ claims: [claim('Buy two get one free', 'Melatonin')] }, { LIVE_LOOKUPS: '0' });
    expect(result.meta.productGate).toBeUndefined();
    expect(result.meta.recalls).not.toBe('not run (no health product identified)');
  });

  it('still stops a non-product name with no health claim', async () => {
    const result = await verifyScan({ claims: [claim('Buy two get one free', 'Ferris Wheel')] }, { LIVE_LOOKUPS: '0' });
    expect(result.meta.productGate).toMatch(/no health product identified/);
  });

  it('preserves actual capture provenance when the gate stops a media scan (P2b)', async () => {
    const media = { claimId: 'clm_m1', text: 'Ride the giant Ferris wheel', language: 'en', sourceType: 'image' };
    const result = await verifyScan({ claims: [media], captureAdapters: 'live' }, { LIVE_LOOKUPS: '0' });
    expect(result.meta.productGate).toMatch(/no health product identified/);
    expect(result.meta.captureAdapters).toBe('on-device OCR + speech-to-text for media claims');
  });
});
