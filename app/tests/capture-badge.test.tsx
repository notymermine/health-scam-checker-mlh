// @vitest-environment jsdom
// Badge honesty: the capture source badge follows ACTUAL adapter modes and
// re-renders on async engine outcomes (subscription), never a static
// load-time capability check. Provenance honesty: the token sent to
// /api/verify comes from the run snapshot bound to the claims being sent,
// not the engines' current global state.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { AppAdapters, RunProvenance } from '../src/capture/liveAdapters';
import type { CapturedClaim } from '@health-scam-checker/multimodal-capture';

const transcript = { text: 'x', provider: 'test', mock: false };
const listeners = new Set<() => void>();
const modes = { ocr: 'mock', stt: 'mock' } as { ocr: string; stt: string };
const noRun: RunProvenance = { ocr: 'not-run', stt: 'not-run' };
let runWindow: RunProvenance = { ...noRun };
let captureClaims: CapturedClaim[] = [];

const fakeAdapters = (): AppAdapters => ({
  ocr: { id: 'ocr', mock: modes.ocr === 'mock', sendsMediaOffDevice: false, recognize: async () => transcript },
  stt: { id: 'stt', mock: modes.stt === 'mock', sendsMediaOffDevice: false, transcribe: async () => transcript },
  warnings: [],
  subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; },
  get ocrMode() { return modes.ocr as AppAdapters['ocrMode']; },
  get sttMode() { return modes.stt as AppAdapters['sttMode']; },
  consumeRunOutcomes() { const r = runWindow; runWindow = { ...noRun }; return r; },
});

vi.mock('../src/capture/liveAdapters', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/capture/liveAdapters')>();
  return { ...original, resolveAppAdapters: () => fakeAdapters() };
});

// Stub the vendored capture UI: it would need real media devices. The stub
// emits claims exactly like the real component does (every claim from a
// screen session carries sourceType 'screen', audio included).
vi.mock('@health-scam-checker/multimodal-capture/react', () => ({
  MultimodalCapture: ({ onClaims }: { onClaims: (claims: CapturedClaim[]) => void }) => (
    <button type="button" onClick={() => onClaims(captureClaims)}>stub-capture</button>
  ),
}));

import { App } from '../src/App';

const screenClaim: CapturedClaim = { claimId: 'c1', text: 'Cures arthritis in days', language: 'en', sourceType: 'screen' };

beforeEach(() => {
  captureClaims = [screenClaim];
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ error: 'stop after capture' }) })));
});

afterEach(() => {
  cleanup();
  listeners.clear();
  modes.ocr = 'mock';
  modes.stt = 'mock';
  runWindow = { ...noRun };
  vi.unstubAllGlobals();
});

const consent = () => fireEvent.click(screen.getByRole('checkbox'));

const sentToken = async (): Promise<string> => {
  consent();
  fireEvent.click(screen.getByText('stub-capture'));
  fireEvent.click(await screen.findByText(/Send 1 claim for checking/));
  await act(async () => { await Promise.resolve(); });
  const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls;
  const verifyCall = calls.find((c: unknown[]) => String(c[0]).includes('/api/verify'));
  if (!verifyCall) throw new Error('no /api/verify call captured');
  return JSON.parse(String((verifyCall[1] as { body: string }).body)).captureAdapters;
};

describe('capture source badge', () => {
  it('starts on the honest mock label in a non-worker environment', () => {
    render(<App />);
    expect(screen.getAllByText(/mock adapters: sample text, media not read/).length).toBeGreaterThan(0);
  });

  it('re-renders when engines report success, per modality', () => {
    render(<App />);
    act(() => { modes.ocr = 'succeeded'; modes.stt = 'ready'; for (const cb of listeners) cb(); });
    expect(screen.getByText(/OCR: on-device; speech-to-text: on-device \(not yet run\)/)).toBeInTheDocument();
  });

  it('shows failure honestly instead of rounding up to live', () => {
    render(<App />);
    act(() => { modes.ocr = 'failed'; modes.stt = 'succeeded'; for (const cb of listeners) cb(); });
    expect(screen.getByText(/OCR: failed \(not used\); speech-to-text: on-device/)).toBeInTheDocument();
  });
});

describe('provenance sent with claims', () => {
  it('mixed screen+audio session: claims say screen, token covers OCR and STT', async () => {
    runWindow = { ocr: 'succeeded', stt: 'succeeded' };
    render(<App />);
    expect(await sentToken()).toBe('live');
  });

  it('screen grab without audio: token never implies speech-to-text ran', async () => {
    runWindow = { ocr: 'succeeded', stt: 'not-run' };
    render(<App />);
    expect(await sentToken()).toBe('ocr-live');
  });

  it('retained claims keep their snapshot after a later failure flips global state', async () => {
    runWindow = { ocr: 'succeeded', stt: 'not-run' };
    render(<App />);
    consent();
    fireEvent.click(screen.getByText('stub-capture'));
    // a later capture attempt fails while the earlier claims sit in review
    act(() => { modes.ocr = 'failed'; modes.stt = 'failed'; for (const cb of listeners) cb(); });
    fireEvent.click(await screen.findByText(/Send 1 claim for checking/));
    await act(async () => { await Promise.resolve(); });
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls;
    const verifyCall = calls.find((c: unknown[]) => String(c[0]).includes('/api/verify'));
    if (!verifyCall) throw new Error('no /api/verify call captured');
    const body = JSON.parse(String((verifyCall[1] as { body: string }).body));
    expect(body.captureAdapters).toBe('ocr-live');
    expect(body.claims[0].claimId).toBe('c1');
  });

  it('mock engines never send a live token', async () => {
    runWindow = { ocr: 'mock', stt: 'not-run' };
    render(<App />);
    expect(await sentToken()).toBe('mock');
  });
});
