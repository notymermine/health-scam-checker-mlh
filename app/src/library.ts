// Device-local scan Library. Implements the approved demo storage policy:
// scan history stays on the user's own device (browser localStorage), never
// sent to the shared database. Everything here is reversible: "clear" wipes
// the record and nothing else has a copy.
import type { ScanResult } from './contract';

export interface LibraryEntry {
  scan: ScanResult;
  savedAt: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY = 'hsc.library.v1';
const MAX_ENTRIES = 50;

function parse(raw: string | null): LibraryEntry[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((e) => e && typeof e === 'object' && e.scan && typeof e.savedAt === 'string');
  } catch {
    return [];
  }
}

export function listScans(storage: StorageLike | undefined): LibraryEntry[] {
  if (!storage) return [];
  try {
    return parse(storage.getItem(KEY));
  } catch {
    return [];
  }
}

export function saveScan(storage: StorageLike | undefined, scan: ScanResult, now: () => Date = () => new Date()): void {
  if (!storage) return;
  try {
    const entries = [{ scan, savedAt: now().toISOString() }, ...listScans(storage)].slice(0, MAX_ENTRIES);
    storage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Storage full or blocked: the Library is an affordance, not a requirement.
  }
}

export function removeScan(storage: StorageLike | undefined, scanId: string): void {
  if (!storage) return;
  try {
    storage.setItem(KEY, JSON.stringify(listScans(storage).filter((e) => e.scan.scanId !== scanId)));
  } catch { /* ignore */ }
}

export function clearScans(storage: StorageLike | undefined): void {
  if (!storage) return;
  try { storage.removeItem(KEY); } catch { /* ignore */ }
}
