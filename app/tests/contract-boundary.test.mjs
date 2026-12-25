// @vitest-environment node
// TS/Python contract boundary: TS-side CapturedClaim objects cross into the
// Agent 03 Python module (real python3 child process, fixture fetch mode) and
// its findings come back over JSON. Both directions are validated against the
// frozen shared contract at runtime.
import { describe, it, expect } from 'vitest';
import { runRegulatory, verifyScan, regulatoryMode, clinicalEvidence } from '../server/verify.mjs';
import { isCheckFinding, isScanResult, isCapturedClaim } from '../server/contract-validate.mjs';

const claim = {
  claimId: 'clm_test001',
  text: 'DemoCure cures the flu overnight, doctors hate it!',
  language: 'en',
  productName: 'DemoCure',
  promoterName: 'Dr. Jane Doe',
  sourceType: 'text',
};

describe('shared contract (TS side)', () => {
  it('accepts a well-formed CapturedClaim and rejects shape violations', () => {
    expect(isCapturedClaim(claim)).toBe(true);
    expect(isCapturedClaim({ ...claim, claimId: 'bad' })).toBe(false);
    expect(isCapturedClaim({ ...claim, sourceType: 'hologram' })).toBe(false);
    expect(isCapturedClaim({ ...claim, ingredientNames: ['a', 1] })).toBe(false);
  });
});

describe('TS -> Python -> TS boundary (Agent 03 module, fixture mode)', () => {
  it('check_product returns a contract-valid CheckFinding with module details preserved', async () => {
    const finding = await runRegulatory({ action: 'check_product', query: { productName: 'DemoCure' } }, 'fixture');
    expect(isCheckFinding(finding)).toBe(true);
    // The fixture reports an UNAPPROVED marketing category: module must flag concern.
    expect(finding.status).toBe('concern');
    expect(finding.details?.classification).toBe('unapproved_product');
    expect(finding.details?.jurisdiction).toBe('US');
    expect(finding.evidence.some(e => e.sourceId === 'openFDA-ndc' && e.sourceUrl?.startsWith('https://api.fda.gov/'))).toBe(true);
  });

  it('promoter returns a contract-valid CheckFinding from NPPES fixture', async () => {
    const finding = await runRegulatory({ action: 'promoter', fields: { npi: '1234567893', first_name: '', last_name: '', state: '' } }, 'fixture');
    expect(isCheckFinding(finding)).toBe(true);
    // Unique active NPI without a board adapter stays not_verified per module policy.
    expect(finding.status).toBe('not_verified');
    expect(finding.limitations.some(l => l.includes('state-board'))).toBe(true);
  });

  it('disabled mode degrades to honest abstention, never a fabricated match', async () => {
    const finding = await runRegulatory({ action: 'check_product', query: { productName: 'DemoCure' } }, 'disabled');
    expect(isCheckFinding(finding)).toBe(true);
    expect(finding.status).toBe('not_verified');
    expect(finding.summary).toMatch(/unavailable|incomplete/i);
  });

  it('mode resolution is env-gated and never defaults to live', () => {
    expect(regulatoryMode({})).toBe('disabled');
    expect(regulatoryMode({ LIVE_LOOKUPS: '0' })).toBe('disabled');
    expect(regulatoryMode({ REGULATORY_FIXTURES: '1' })).toBe('fixture');
    expect(regulatoryMode({ LIVE_LOOKUPS: '1' })).toBe('live');
  });
});

describe('verifyScan assembly', () => {
  it('assembles a contract-valid ScanResult from claims in fixture mode', async () => {
    const scan = await verifyScan({ claims: [claim], captureAdapters: 'mock' }, { REGULATORY_FIXTURES: '1' });
    expect(isScanResult(scan)).toBe(true);
    expect(scan.capturedClaims).toHaveLength(1);
    expect(scan.regulatoryCheck?.status).toBe('concern');
    expect(scan.clinicalEvidenceCheck?.status).not.toBe('verified');
    // Transparency header must lead the patient safety finding.
    expect(scan.meta.regulatoryLookups).toContain('fixture');
  });

  it('live clinical evidence degrades honestly when PubMed is unreachable', async () => {
    const failingFetch = async () => { throw new Error('network blocked in test'); };
    const { finding, label } = await clinicalEvidence('DemoCure cures the flu', 'DemoCure', { live: true, fetch: failingFetch });
    expect(isCheckFinding(finding)).toBe(true);
    expect(finding.status).not.toBe('verified');
    expect(finding.limitations.join(' ')).toMatch(/retrieval failed|unavailable/i);
    expect(label).toMatch(/^live PubMed query \(0 record\(s\)/);
  });

  it('offline clinical evidence abstains and is labeled offline', async () => {
    const { finding, label } = await clinicalEvidence('DemoCure cures the flu', 'DemoCure', {});
    expect(isCheckFinding(finding)).toBe(true);
    expect(finding.status).toBe('insufficient_evidence');
    expect(label).toMatch(/^offline:/);
  });

  it('rejects contract-violating claims and unknown demo profiles', async () => {
    await expect(verifyScan({ claims: [{ ...claim, claimId: 'x' }] }, {})).rejects.toThrow(/contract/);
    await expect(verifyScan({ claims: [] }, {})).rejects.toThrow(/claims/);
  });
});
