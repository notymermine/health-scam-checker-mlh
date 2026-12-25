import { useState } from 'react';
import type { ScanResult } from './contract';
import { FindingsPanel } from './FindingsPanel';
import { clearScans, listScans, removeScan, type StorageLike } from './library';

// Device-local Library: past scans stored only in this browser (approved demo
// storage policy). Reversible: per-entry remove and clear-all are real deletes.
export function LibraryPanel({ storage, onClose }: { storage: StorageLike | undefined; onClose: () => void }) {
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<ScanResult | null>(null);
  const entries = listScans(storage);
  void version;

  const refresh = () => setVersion((v) => v + 1);

  return (
    <section aria-label="library" className="library">
      <div className="section-head">
        <h2>Library (this device only)</h2>
        <button type="button" onClick={onClose}>Back to scan</button>
      </div>
      <p className="gated">Saved scans live only in this browser's local storage. They are never uploaded.</p>
      {entries.length === 0 ? (
        <p data-testid="library-empty">No saved scans yet. Run a scan and it will appear here.</p>
      ) : (
        <>
          <ul>
            {entries.map((e) => (
              <li key={e.scan.scanId}>
                <button type="button" onClick={() => setOpen(e.scan)}>
                  {e.scan.capturedClaims[0]?.productName ?? e.scan.capturedClaims[0]?.text.slice(0, 60) ?? 'scan'}
                  {' - '}{new Date(e.savedAt).toLocaleString()}
                </button>
                <button type="button" aria-label="remove" onClick={() => { removeScan(storage, e.scan.scanId); refresh(); }}>Remove</button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => { clearScans(storage); refresh(); }}>Clear all saved scans</button>
        </>
      )}
      {open && (
        <section aria-label="saved findings">
          <h3>Saved findings</h3>
          <FindingsPanel scan={open} />
        </section>
      )}
    </section>
  );
}
