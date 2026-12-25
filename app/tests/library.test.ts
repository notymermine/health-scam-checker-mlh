import { describe, expect, it } from 'vitest';
import { listScans, saveScan, removeScan, clearScans, type StorageLike } from '../src/library';
import type { ScanResult } from '../src/contract';

function memStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function scan(id: string): ScanResult {
  return {
    scanId: id,
    capturedClaims: [{ claimId: 'clm_' + id, text: 'DemoCure cures the flu', language: 'en', productName: 'DemoCure', sourceType: 'text' }],
    createdAt: '2026-11-08T00:00:00.000Z',
    meta: { captureAdapters: 'mock', medicalEvidence: 'offline', recalls: 'offline', regulatoryLookups: 'fixture' },
  };
}

describe('device-local Library', () => {
  it('saves, lists newest-first, removes and clears scans on-device only', () => {
    const s = memStorage();
    saveScan(s, scan('a'), () => new Date('2026-11-08T00:01:00Z'));
    saveScan(s, scan('b'), () => new Date('2026-11-08T00:02:00Z'));
    const entries = listScans(s);
    expect(entries.map((e) => e.scan.scanId)).toEqual(['b', 'a']);
    expect(entries[0].savedAt).toBe('2026-11-08T00:02:00.000Z');
    removeScan(s, 'a');
    expect(listScans(s).map((e) => e.scan.scanId)).toEqual(['b']);
    clearScans(s);
    expect(listScans(s)).toEqual([]);
    expect(s.map.size).toBe(0);
  });

  it('caps history at 50 entries and tolerates corrupt or blocked storage', () => {
    const s = memStorage();
    for (let i = 0; i < 60; i++) saveScan(s, scan('s' + i));
    expect(listScans(s)).toHaveLength(50);
    s.setItem('hsc.library.v1', 'not json{{{');
    expect(listScans(s)).toEqual([]);
    const blocked: StorageLike = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(() => saveScan(blocked, scan('x'))).not.toThrow();
    expect(listScans(blocked)).toEqual([]);
  });

  it('is a no-op without storage', () => {
    expect(() => saveScan(undefined, scan('x'))).not.toThrow();
    expect(listScans(undefined)).toEqual([]);
  });
});
