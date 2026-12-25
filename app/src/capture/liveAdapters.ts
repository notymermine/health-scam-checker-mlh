import { resolveAdapters, type OcrAdapter, type ResolvedAdapters, type SttAdapter } from '@health-scam-checker/multimodal-capture';
import { createTesseractOcr } from './tesseractOcr';
import { createWhisperStt } from './whisperStt';

/**
 * Actual per-modality state:
 * - mock: the labeled fallback adapter is selected; media is NOT read.
 * - ready: a real on-device engine is selected but has not run yet. Not proof
 *   of anything - never reported as "live".
 * - succeeded: the engine has actually extracted text at least once.
 * - failed: the engine threw at init or runtime. Never rounded back up.
 */
export type AdapterMode = 'mock' | 'ready' | 'succeeded' | 'failed';

/**
 * Per-run extraction provenance, snapshotted when a capture produces claims
 * and bound to THOSE claims. Unlike the global adapter modes (which describe
 * the engines right now), a run snapshot cannot be flipped by a later failed
 * or cancelled capture, and it records which modalities the session actually
 * exercised - so a screen capture with a soundtrack reports OCR and STT even
 * though every claim carries the single sourceType 'screen'.
 */
export interface RunProvenance {
  ocr: 'succeeded' | 'failed' | 'mock' | 'not-run';
  stt: 'succeeded' | 'failed' | 'mock' | 'not-run';
}

export interface AppAdapters extends ResolvedAdapters {
  readonly ocrMode: AdapterMode;
  readonly sttMode: AdapterMode;
  /** Fires on every mode transition so React badges re-render after async
   *  engine success/failure (a getter alone is not reactive). */
  subscribe(cb: () => void): () => void;
  /** Returns the per-modality outcomes since the previous call and resets
   *  the window. Call it when a capture yields claims; the result travels
   *  with those claims as their extraction provenance. */
  consumeRunOutcomes(): RunProvenance;
}

export interface AdapterFactories {
  ocr?: () => OcrAdapter;
  stt?: () => SttAdapter;
  /** Test seam: force the capability verdict instead of probing globals. */
  onDeviceOk?: boolean;
}

interface Tracked {
  mode: AdapterMode;
  /** Executions observed in the current run window. */
  ran: boolean;
  sawSuccess: boolean;
  sawFailure: boolean;
}

/** Wrap an adapter so execution outcomes drive the tracked mode: first
 *  success marks 'succeeded', any throw marks 'failed', subscribers are
 *  notified, and the error still propagates to the caller. Mock adapters are
 *  wrapped too, so their executions count toward the run window without ever
 *  leaving mock mode. */
function trackExecution<A extends OcrAdapter | SttAdapter>(adapter: A, t: Tracked, notify: () => void): A {
  if (adapter.mock) {
    t.mode = 'mock';
    const wrappedMock = { ...adapter } as Record<string, unknown>;
    for (const key of Object.keys(adapter) as (keyof A)[]) {
      const value = adapter[key];
      if (typeof value !== 'function') continue;
      wrappedMock[key as string] = async (...args: unknown[]) => {
        t.ran = true;
        t.sawSuccess = true; // the mock engine produced its labeled sample text
        return (value as (...a: unknown[]) => Promise<unknown>).apply(adapter, args);
      };
    }
    return wrappedMock as A;
  }
  t.mode = 'ready';
  const wrapped = { ...adapter } as Record<string, unknown>;
  for (const key of Object.keys(adapter) as (keyof A)[]) {
    const value = adapter[key];
    if (typeof value !== 'function') continue;
    wrapped[key as string] = async (...args: unknown[]) => {
      t.ran = true;
      try {
        const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(adapter, args);
        t.sawSuccess = true;
        if (t.mode === 'ready') { t.mode = 'succeeded'; notify(); }
        return result;
      } catch (error) {
        t.sawFailure = true;
        if (t.mode !== 'failed') { t.mode = 'failed'; notify(); }
        throw error;
      }
    };
  }
  return wrapped as A;
}

function consume(t: Tracked): RunProvenance['ocr'] {
  // A mock engine that ran is 'mock': the modality was exercised but no real
  // extraction happened, so it counts as used yet never as live.
  const outcome: RunProvenance['ocr'] = !t.ran ? 'not-run' : t.mode === 'mock' ? 'mock' : t.sawSuccess ? 'succeeded' : 'failed';
  t.ran = false;
  t.sawSuccess = false;
  t.sawFailure = false;
  return outcome;
}

/**
 * Adapter resolution for the app. Image OCR (tesseract.js) and audio
 * transcription (whisper-tiny.en) run on-device in WASM wherever the browser
 * supports Workers and AudioContext. Model files are served same-origin (see
 * scripts/setup-tesseract-assets.mjs and setup-stt-assets.mjs).
 *
 * Honesty contract: provenance and UI reflect the per-modality AdapterMode
 * and per-run RunProvenance, not the load-time capability check. Environments
 * without those primitives (jsdom tests, very old browsers) keep the capture
 * package's labeled mock adapters. Partial states are reported as partial,
 * never rounded up.
 *
 * The vendored capture package supplies the pipeline, live-capture UI and
 * fallback mocks, unmodified; we only inject our adapters through its public
 * interface.
 */
export function resolveAppAdapters(factories: AdapterFactories = {}): AppAdapters {
  const base = resolveAdapters({});
  const listeners = new Set<() => void>();
  const notify = () => { for (const cb of listeners) cb(); };
  const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

  const onDeviceOk = factories.onDeviceOk ?? (typeof document !== 'undefined'
    && typeof Worker !== 'undefined'
    && (typeof AudioContext !== 'undefined' || typeof OfflineAudioContext !== 'undefined'));

  if (!onDeviceOk) {
    const ocrTracked: Tracked = { mode: 'mock', ran: false, sawSuccess: false, sawFailure: false };
    const sttTracked: Tracked = { mode: 'mock', ran: false, sawSuccess: false, sawFailure: false };
    return {
      ...base,
      ocr: trackExecution(base.ocr, ocrTracked, notify),
      stt: trackExecution(base.stt, sttTracked, notify),
      subscribe,
      get ocrMode(): AdapterMode { return this.ocr.mock ? 'mock' : 'ready'; },
      get sttMode(): AdapterMode { return this.stt.mock ? 'mock' : 'ready'; },
      consumeRunOutcomes: () => ({ ocr: consume(ocrTracked), stt: consume(sttTracked) }),
    };
  }

  const ocrTracked: Tracked = { mode: 'mock', ran: false, sawSuccess: false, sawFailure: false };
  const sttTracked: Tracked = { mode: 'mock', ran: false, sawSuccess: false, sawFailure: false };
  const ocr = trackExecution(factories.ocr?.() ?? createTesseractOcr(), ocrTracked, notify);
  const stt = trackExecution(factories.stt?.() ?? createWhisperStt(), sttTracked, notify);
  const warnings = base.warnings.filter(w => !w.startsWith('No OCR') && !w.startsWith('No STT'));
  warnings.push('Image text is extracted on this device with tesseract.js OCR; audio is transcribed on this device with whisper-tiny.en STT. Model files are served by this app.');

  return {
    ...base,
    ocr,
    stt,
    warnings,
    subscribe,
    get ocrMode(): AdapterMode { return ocrTracked.mode; },
    get sttMode(): AdapterMode { return sttTracked.mode; },
    consumeRunOutcomes: () => ({ ocr: consume(ocrTracked), stt: consume(sttTracked) }),
  };
}

/**
 * Provenance token for /api/verify, computed from the run snapshot bound to
 * the claims being sent - never from the engines' current global state, so
 * retained claims keep the provenance of the extraction that produced them
 * even after a later capture fails or is cancelled. Modality coverage comes
 * from which adapters actually executed in the run, not from claim
 * sourceType: a screen recording with a soundtrack runs OCR and STT while
 * every claim says 'screen', and an OCR-only screen grab never implies
 * speech-to-text ran. A modality counts as live only when its engine
 * succeeded; a failed or mock engine yields the mock token for that
 * modality - claims whose text exists despite a failed engine did not come
 * from that engine. The server maps each token to the human label on the
 * findings panel.
 */
export function captureAdaptersToken(run: RunProvenance): string {
  const ocrUsed = run.ocr !== 'not-run';
  const sttUsed = run.stt !== 'not-run';
  // 'mock' counts as used (claims may carry mock sample text) but not live.
  const o = run.ocr === 'succeeded';
  const s = run.stt === 'succeeded';
  if (ocrUsed && sttUsed) {
    if (o && s) return 'live';
    if (o) return 'ocr-live-stt-mock';
    if (s) return 'stt-live-ocr-mock';
    return 'mock';
  }
  if (ocrUsed) return o ? 'ocr-live' : 'mock';
  if (sttUsed) return s ? 'stt-live' : 'mock';
  return 'mock'; // text-only scan: the server labels direct text input itself
}
