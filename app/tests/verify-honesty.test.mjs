// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { verifyScan } from '../server/verify.mjs';
import { checkRecalls } from '../server/recalls.mjs';
import { assessClinicalEvidence } from '../packages/medical-evidence/dist/medical/matching.js';

const baseClaim = {
  claimId: 'clm_test001',
  text: 'DemoCure cures the flu',
  language: 'en',
  productName: 'DemoCure',
  sourceType: 'text',
};

describe('verifyScan input validation', () => {
  it('rejects empty claims array', async () => {
    await expect(verifyScan({ claims: [] })).rejects.toMatchObject({ statusCode: 400 });
  });
  it('rejects more than 20 claims', async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...baseClaim, claimId: `c${i}` }));
    await expect(verifyScan({ claims: many })).rejects.toMatchObject({ statusCode: 400 });
  });
  it('rejects malformed claim violating CapturedClaim contract', async () => {
    await expect(verifyScan({ claims: [{ claimId: 'bad' }] })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('identifier screen high‑risk rejection', () => {
  it('rejects claim containing SSN', async () => {
    const bad = { ...baseClaim, claimId: 'clm_ssn', text: 'Patient ssn 123-45-6789 cured' };
    await expect(verifyScan({ claims: [bad] })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('checkRecalls offline behavior', () => {
  it('returns insufficient_evidence with empty evidence when live disabled', async () => {
    const { finding, label } = await checkRecalls('DemoDrug', { live: false });
    expect(finding.status).toBe('insufficient_evidence');
    expect(finding.evidence).toEqual([]);
    expect(label).toMatch(/^offline/);
  });
});

describe('assessClinicalEvidence with zero studies', () => {
  it('produces insufficient_evidence and includes limitation about missing studies', async () => {
    const claim = { ...baseClaim, outcome: 'improved' };
    const { finding } = await assessClinicalEvidence(claim, [], {});
    expect(finding.status).toBe('insufficient_evidence');
    expect(finding.evidence).toEqual([]);
    const hasLim = finding.limitations.some(l => l.includes('No retrieved studies does not mean none exist'));
    expect(hasLim).toBe(true);
  });
});

describe('verifyScan meta fields', () => {
  it('includes all required meta keys', async () => {
    const { meta } = await verifyScan({ claims: [baseClaim] });
    const required = [
      'captureAdapters',
      'medicalEvidence',
      'recalls',
      'regulatoryLookups',
      'drugClaimComparison',
      'identifierScreen',
    ];
    for (const key of required) {
      expect(meta).toHaveProperty(key);
    }
  });
});
