// @vitest-environment node
// Company DB prototype: synthetic data only. Verifies normalization,
// text/core separation, retention purge and deletion. NOT wired to /api/verify.
import { describe, it, expect } from 'vitest';
import { openDatabase, recordScan, purgeExpired, deleteScan } from '../server/db.mjs';

const syntheticFinding = {
  status: 'concern',
  summary: 'SYNTHETIC test finding, not real data.',
  limitations: ['synthetic'],
  evidence: [{ sourceId: 'openFDA-enforcement', sourceUrl: 'https://api.fda.gov/drug/enforcement.json?synthetic=1', excerpt: 'synthetic', retrievedAt: '2026-11-07T00:00:00Z' }],
};

describe('company scan database (synthetic prototype)', () => {
  it('records a scan with random id, separated claim text, and linked check results', () => {
    const db = openDatabase();
    const scanId = recordScan(db, {
      claimText: 'SYNTHETIC claim text',
      productName: 'SyntheticCure',
      checks: [{ type: 'recalls_complaints', finding: syntheticFinding }],
    });
    expect(scanId).toMatch(/^[0-9a-f-]{36}$/); // random UUID, not a text hash
    const scan = db.prepare('SELECT * FROM scans WHERE scan_id = ?').get(scanId);
    expect(scan.promoter_name).toBeNull();
    expect(db.prepare('SELECT claim_text FROM scan_claims WHERE scan_id = ?').get(scanId).claim_text).toBe('SYNTHETIC claim text');
    expect(db.prepare('SELECT COUNT(*) c FROM scan_checks WHERE scan_id = ?').get(scanId).c).toBe(1);
    expect(db.prepare('SELECT COUNT(*) c FROM sources').get().c).toBe(1);
  });

  it('reuses product and source records across scans (company-wide core)', () => {
    const db = openDatabase();
    recordScan(db, { claimText: 'A', productName: 'SameDrug', checks: [{ type: 'regulatory_record', finding: syntheticFinding }] });
    recordScan(db, { claimText: 'B', productName: 'samedrug', checks: [{ type: 'regulatory_record', finding: syntheticFinding }] });
    expect(db.prepare('SELECT COUNT(*) c FROM products').get().c).toBe(1);
    expect(db.prepare('SELECT COUNT(*) c FROM scans').get().c).toBe(2);
    expect(db.prepare('SELECT COUNT(*) c FROM sources').get().c).toBe(1);
  });

  it('retention purge removes expired scan text but keeps the reusable core', () => {
    const db = openDatabase();
    const scanId = recordScan(db, { claimText: 'expire me', productName: 'KeepDrug', checks: [{ type: 'clinical_methodology', finding: syntheticFinding }], retentionDays: -1 });
    expect(purgeExpired(db)).toBe(1);
    expect(db.prepare('SELECT COUNT(*) c FROM scans WHERE scan_id = ?').get(scanId).c).toBe(0);
    expect(db.prepare('SELECT COUNT(*) c FROM scan_claims WHERE scan_id = ?').get(scanId).c).toBe(0);
    expect(db.prepare('SELECT COUNT(*) c FROM products').get().c).toBe(1);
    expect(db.prepare('SELECT COUNT(*) c FROM check_results').get().c).toBe(1);
  });

  it('explicit deletion erases scan and claim text without touching other scans', () => {
    const db = openDatabase();
    const keep = recordScan(db, { claimText: 'keep', productName: 'DrugX' });
    const drop = recordScan(db, { claimText: 'drop', productName: 'DrugX' });
    deleteScan(db, drop);
    expect(db.prepare('SELECT COUNT(*) c FROM scans').get().c).toBe(1);
    expect(db.prepare('SELECT claim_text FROM scan_claims WHERE scan_id = ?').get(keep).claim_text).toBe('keep');
    expect(db.prepare('SELECT COUNT(*) c FROM scan_claims WHERE scan_id = ?').get(drop).c).toBe(0);
  });
});
