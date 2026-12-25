import { describe, expect, it, vi } from 'vitest';
import type { OcrAdapter, SttAdapter } from '@health-scam-checker/multimodal-capture';
import { captureAdaptersToken, resolveAppAdapters, type RunProvenance } from './liveAdapters';

const transcript = { text: 'x', provider: 'test', mock: false };
const okOcr = (): OcrAdapter => ({ id: 't', mock: false, sendsMediaOffDevice: false, recognize: async () => transcript });
const okStt = (): SttAdapter => ({ id: 't', mock: false, sendsMediaOffDevice: false, transcribe: async () => transcript });
const failingOcr = (): OcrAdapter => ({ id: 't', mock: false, sendsMediaOffDevice: false, recognize: async () => { throw new Error('model load failed'); } });
const mockOcr = (): OcrAdapter => ({ id: 'm', mock: true, sendsMediaOffDevice: false, recognize: async () => ({ text: 'sample', provider: 'mock', mock: true }) });

const noRun: RunProvenance = { ocr: 'not-run', stt: 'not-run' };

// jsdom has no Worker/AudioContext, so resolution must fall back to the
// capture package's labeled mocks - honestly flagged, never silently "live".
describe('resolveAppAdapters in a non-worker environment', () => {
  it('keeps the labeled mock adapters and reports mock mode', () => {
    const a = resolveAppAdapters();
    expect(a.ocrMode).toBe('mock');
    expect(a.sttMode).toBe('mock');
    expect(a.warnings.join(' ')).not.toContain('never leaves the device');
  });
});

describe('mode lifecycle', () => {
  it('a selected engine starts ready, not proven live', () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: okOcr, stt: okStt });
    expect(a.ocrMode).toBe('ready');
    expect(a.sttMode).toBe('ready');
    // ready is not execution: the run window is empty
    expect(a.consumeRunOutcomes()).toEqual(noRun);
    expect(captureAdaptersToken(noRun)).toBe('mock');
  });

  it('first successful extraction marks succeeded and notifies subscribers', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: okOcr, stt: okStt });
    const cb = vi.fn();
    a.subscribe(cb);
    await a.ocr.recognize(new Blob(['img']));
    expect(a.ocrMode).toBe('succeeded');
    expect(cb).toHaveBeenCalledTimes(1);
    expect(a.consumeRunOutcomes()).toEqual({ ocr: 'succeeded', stt: 'not-run' });
  });

  it('an engine failure marks failed, notifies, and never rounds back up', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: failingOcr, stt: okStt });
    const cb = vi.fn();
    a.subscribe(cb);
    await expect(a.ocr.recognize(new Blob(['img']))).rejects.toThrow('model load failed');
    expect(a.ocrMode).toBe('failed');
    expect(cb).toHaveBeenCalledTimes(1);
    const run = a.consumeRunOutcomes();
    expect(run.ocr).toBe('failed');
    expect(captureAdaptersToken(run)).not.toBe('live');
  });

  it('a mock-injected modality stays mock but its execution still counts as used', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: mockOcr, stt: okStt });
    expect(a.ocrMode).toBe('mock');
    expect(a.sttMode).toBe('ready');
    await a.ocr.recognize(new Blob(['img']));
    const run = a.consumeRunOutcomes();
    expect(run.ocr).toBe('mock'); // the mock engine ran, honestly labeled
    expect(captureAdaptersToken(run)).toBe('mock'); // used, never live
  });
});

describe('per-run provenance (snapshot bound to claims)', () => {
  it('mixed screen+audio: both adapters ran, one sourceType, token covers both', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: okOcr, stt: okStt });
    await a.ocr.recognize(new Blob(['frame']));
    await a.stt.transcribe(new Blob(['audio']));
    // every claim from this session carries sourceType 'screen'; the token
    // must still reflect BOTH executed modalities.
    const run = a.consumeRunOutcomes();
    expect(run).toEqual({ ocr: 'succeeded', stt: 'succeeded' });
    expect(captureAdaptersToken(run)).toBe('live');
  });

  it('screen grab without audio: only OCR ran, token never implies STT', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: okOcr, stt: okStt });
    await a.ocr.recognize(new Blob(['frame']));
    const run = a.consumeRunOutcomes();
    expect(captureAdaptersToken(run)).toBe('ocr-live');
  });

  it('STT success with OCR failure is partial, not mock and not live', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: failingOcr, stt: okStt });
    await expect(a.ocr.recognize(new Blob(['frame']))).rejects.toThrow();
    await a.stt.transcribe(new Blob(['audio']));
    const run = a.consumeRunOutcomes();
    expect(captureAdaptersToken(run)).toBe('stt-live-ocr-mock');
  });

  it('a later failed/cancelled capture does not rewrite an earlier run snapshot', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: okOcr, stt: okStt });
    await a.ocr.recognize(new Blob(['img']));
    const retained = a.consumeRunOutcomes(); // snapshot bound to the retained claims
    // later capture attempt fails (or is cancelled) and flips global state
    const failing = resolveAppAdapters({ onDeviceOk: true, ocr: failingOcr, stt: okStt });
    await expect(failing.ocr.recognize(new Blob(['x']))).rejects.toThrow();
    // the retained claims keep THEIR run's provenance
    expect(captureAdaptersToken(retained)).toBe('ocr-live');
  });

  it('the run window resets after consumption', async () => {
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: okOcr, stt: okStt });
    await a.ocr.recognize(new Blob(['img']));
    a.consumeRunOutcomes();
    expect(a.consumeRunOutcomes()).toEqual(noRun);
  });

  it('a cancelled run (abort) is failed, not live, in its own snapshot', async () => {
    const abortOcr = (): OcrAdapter => ({ id: 't', mock: false, sendsMediaOffDevice: false, recognize: async () => { throw new DOMException('aborted', 'AbortError'); } });
    const a = resolveAppAdapters({ onDeviceOk: true, ocr: abortOcr, stt: okStt });
    await expect(a.ocr.recognize(new Blob(['img']))).rejects.toThrow();
    const run = a.consumeRunOutcomes();
    expect(run.ocr).toBe('failed');
    expect(captureAdaptersToken(run)).toBe('mock');
  });
});
