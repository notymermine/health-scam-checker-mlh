import { useEffect, useMemo, useRef, useState } from 'react';
import { createCapturePipeline, type CapturedClaim } from '@health-scam-checker/multimodal-capture';
import { resolveAppAdapters, captureAdaptersToken, type AdapterMode, type RunProvenance } from './capture/liveAdapters';
import { MultimodalCapture } from '@health-scam-checker/multimodal-capture/react';
import '@health-scam-checker/multimodal-capture/styles.css';
import type { ScanResult } from './contract';
import { ConsentGate } from './ConsentGate';
import { FindingsPanel } from './FindingsPanel';
import { ReviewSend } from './ReviewSend';
import { SourceBadge } from './SourceBadge';
import { LibraryPanel } from './LibraryPanel';
import { saveScan, type StorageLike } from './library';


// Preview affordance for visual review: ?preview=findings runs the REAL
// backend with a labeled fixture claim, so every
// value on screen (scan id, timestamps, findings, badges) is genuine output
// bound to the visible inputs, never a mock-up.
const PREVIEW_CLAIM: CapturedClaim = {
  claimId: 'clm_preview',
  text: 'DemoCure cures the flu overnight, doctors hate it!',
  language: 'en',
  productName: 'DemoCure',
  sourceType: 'text',
};


// ?preview=review renders the review step with a flagged sample claim for
// visual verification only; the panel is pure local state (nothing sent).
const PREVIEW_FLAGGED_CLAIM: CapturedClaim = {
  claimId: 'clm_preview_review',
  text: 'Call 555-123-4567 for your miracle cure, MRN: ABC12345',
  language: 'en',
  sourceType: 'text',
};


export function App() {
  const preview = typeof location !== 'undefined' && location.search.includes('preview=findings');
  const previewReview = typeof location !== 'undefined' && location.search.includes('preview=review');
  if (previewReview) {
    return (
      <main className="app">
        <ReviewSend claims={[PREVIEW_FLAGGED_CLAIM]} busy={false} onSend={() => {}} onCancel={() => {}} />
      </main>
    );
  }
  const [consented, setConsented] = useState(preview);
  const [pendingClaims, setPendingClaims] = useState<CapturedClaim[] | null>(null);
  const [pendingRun, setPendingRun] = useState<RunProvenance | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');


  const [view, setView] = useState<'scan' | 'library'>('scan');
  // Device-local Library storage (approved demo policy: history stays on
  // this device; the shared database never receives claims).
  const libraryStorage = useMemo<StorageLike | undefined>(() => {
    try { return window.localStorage; } catch { return undefined; }
  }, []);

  // On-device tesseract.js OCR + whisper-tiny.en STT with same-origin model
  // assets; labeled mock fallback without Worker/AudioContext. Badge and
  // provenance follow the ACTUAL per-modality mode (mock / ready / succeeded
  // / failed), and the subscription re-renders on async engine outcomes.
  const resolved = useMemo(() => resolveAppAdapters(), []);
  const pipeline = useMemo(() => createCapturePipeline(resolved), [resolved]);
  const [, setAdapterVersion] = useState(0);
  useEffect(() => resolved.subscribe(() => setAdapterVersion(v => v + 1)), [resolved]);
  const adaptersMock = resolved.ocrMode === 'mock' && resolved.sttMode === 'mock';
  const modeWord = (m: AdapterMode) => m === 'mock' ? 'sample text (mock)'
    : m === 'ready' ? 'on-device (not yet run)'
    : m === 'succeeded' ? 'on-device'
    : 'failed (not used)';


  async function verify(claims: CapturedClaim[], run: RunProvenance) {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Provenance of the extraction that produced THESE claims (snapshot
        // taken when they arrived), never the engines' current global state.
        body: JSON.stringify({ claims, captureAdapters: captureAdaptersToken(run) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `verify failed (${res.status})`);
      setScan(body as ScanResult);
      saveScan(libraryStorage, body as ScanResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }


  // Captured claims never go straight to the server: they land in the
  // review-and-redact step first, and only the user-confirmed text is sent.
  // A new capture supersedes any earlier result: clear the old findings so a
  // previous image's verdict can never read as belonging to the capture now
  // on screen.
  const onClaims = (claims: CapturedClaim[]) => {
    setScan(null);
    // Bind this capture's extraction provenance to its claims. A later failed
    // or cancelled capture flips global engine state but cannot rewrite what
    // produced the text now sitting in review.
    setPendingClaims(claims);
    setPendingRun(resolved.consumeRunOutcomes());
  };
  const onReviewedSend = (claims: CapturedClaim[]) => {
    const run = pendingRun ?? { ocr: 'not-run' as const, stt: 'not-run' as const };
    setPendingClaims(null);
    setPendingRun(null);
    void verify(claims, run);
  };


  const previewRan = useRef(false);
  useEffect(() => {
    if (!preview || previewRan.current) return;
    previewRan.current = true;
    void verify([PREVIEW_CLAIM], { ocr: 'not-run', stt: 'not-run' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);


  return (
    <main className="app">
      <header>
        <h1>Health Scam Checker</h1>
        <p className="tagline">Research and education demo. Not medical advice. No result here is a safety clearance or proof of fraud.</p>
        <nav aria-label="app">
          <button type="button" disabled={view === 'scan'} onClick={() => setView('scan')}>Scan</button>
          <button type="button" disabled={view === 'library'} onClick={() => setView('library')}>Library</button>
          <a href="/learning/">Learn</a>
        </nav>
      </header>

      {view === 'library' && (
        <LibraryPanel storage={libraryStorage} onClose={() => setView('scan')} />
      )}

      {view === 'scan' && (<>


      <ConsentGate consented={consented} onConsent={setConsented} />


      <section aria-label="capture" className={consented ? '' : 'disabled'}>
        <div className="section-head">
          <h2>1. Capture a claim</h2>
          <SourceBadge kind={adaptersMock ? 'mock' : 'live'} label={adaptersMock ? 'mock adapters: sample text, media not read' : `OCR: ${modeWord(resolved.ocrMode)}; speech-to-text: ${modeWord(resolved.sttMode)}`} />
        </div>
        {consented
          ? <MultimodalCapture pipeline={pipeline} onClaims={onClaims} />
          : <p className="gated" data-testid="capture-gated">Capture controls unlock after you review and accept the consent notice above.</p>}
      </section>


      {pendingClaims && (
        <ReviewSend claims={pendingClaims} busy={busy} onSend={onReviewedSend} onCancel={() => setPendingClaims(null)} />
      )}


      {busy && <p role="status">Checking claim…</p>}
      {error && <p role="alert" className="error">{error}</p>}


      {scan && (
        <section aria-label="findings">
          <h2>2. Findings</h2>
          <FindingsPanel scan={scan} />
        </section>
      )}
      </>)}
    </main>
  );
}
