// @vitest-environment jsdom
// UI: consent gating and findings rendering with source badges.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { App } from '../src/App';
import type { ScanResult } from '../src/contract';

const scanFixture: ScanResult = {
  scanId: 'scan_test',
  capturedClaims: [{ claimId: 'clm_ui1', text: 'DemoCure cures the flu overnight', language: 'en', productName: 'DemoCure', sourceType: 'text' }],
  regulatoryCheck: {
    status: 'concern',
    summary: 'Matched FDA listing reports an unapproved marketing category.',
    evidence: [{ sourceId: 'openFDA-ndc', sourceUrl: 'https://api.fda.gov/drug/ndc.json?x', excerpt: 'Retrieved 1 candidate records.', retrievedAt: '2026-11-07T00:00:00Z' }],
    limitations: ['Record matching does not verify a physical product.'],
  },
  clinicalEvidenceCheck: {
    status: 'insufficient_evidence',
    summary: 'No studies retrieved in this deployment.',
    evidence: [],
    limitations: ['Live study retrieval is disabled in this demo deployment.'],
  },
  createdAt: '2026-11-07T00:00:00Z',
  meta: {
    captureAdapters: 'direct text input; no OCR/STT adapter involved',
    medicalEvidence: 'offline: no live study retrieval in this deployment',
    recalls: 'offline: no live recall/complaint lookup in this deployment',
    regulatoryLookups: 'offline fixture responses',
    identifierScreen: 'no common identifier patterns detected (best-effort screen)',
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(cleanup);

function consentCheckbox() {
  return within(screen.getByLabelText('consent', { selector: 'section' })).getByRole('checkbox');
}

describe('consent gating', () => {
  it('capture controls are gated until explicit consent', async () => {
    render(<App />);
    expect(screen.getByTestId('capture-gated')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Text' })).not.toBeInTheDocument();

    fireEvent.click(consentCheckbox());
    await waitFor(() => expect(screen.queryByTestId('capture-gated')).not.toBeInTheDocument());
    expect(await screen.findByRole('tab', { name: 'Text' })).toBeInTheDocument();
  });

  it('consent notice states mock adapters and disabled live lookups', () => {
    render(<App />);
    expect(screen.getAllByText(/mock adapters/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/disabled in this deployment/).length).toBeGreaterThan(0);
  });
});

describe('findings rendering', () => {
  it('renders every finding with status and honest source badges after verify', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/verify')) {
        return new Response(JSON.stringify(scanFixture), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    }));
    render(<App />);
    fireEvent.click(consentCheckbox());

    // Drive the real capture component: Text tab -> paste -> Extract claims ->
    // Send to verification opens the review-and-redact step -> explicit send.
    fireEvent.click(await screen.findByRole('tab', { name: 'Text' }));
    const textbox = await screen.findByLabelText(/Paste the ad/i);
    fireEvent.change(textbox, { target: { value: 'DemoCure cures the flu overnight' } });
    fireEvent.click(screen.getByRole('button', { name: 'Extract claims' }));
    fireEvent.click(await screen.findByRole('button', { name: /Send to verification/ }));
    // Review step: nothing was sent yet (fetch not called), user must confirm.
    const review = await screen.findByLabelText('review before sending', { selector: 'section' });
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(within(review).getByRole('button', { name: /Send 1 claim for checking/ }));

    await waitFor(() => expect(screen.getByTestId('status-Maker / promoter credibility')).toHaveTextContent('not verified'), { timeout: 5000 });
    // No promoter identity in the fixture claim: credibility abstains, and the
    // FDA record renders as product status (concern), not maker credibility.
    expect(screen.getByTestId('product-approval-record')).toHaveTextContent('concern');
    expect(screen.getByTestId('product-approval-record')).toHaveTextContent('product status, not maker credibility');
    // Source honesty badges
    expect(screen.getByText('offline fixture responses')).toBeInTheDocument();
    expect(screen.getByText('offline: no live study retrieval in this deployment')).toBeInTheDocument();
    expect(screen.getByText('direct text input; no OCR/STT adapter involved')).toBeInTheDocument();
    expect(screen.getByTestId('identifier-screen')).toHaveTextContent('no common identifier patterns detected');
  });

  it('review step blocks sending on patient identifiers until redacted, and warns on contact info', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/verify')) {
        return new Response(JSON.stringify(scanFixture), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    fireEvent.click(consentCheckbox());

    fireEvent.click(await screen.findByRole('tab', { name: 'Text' }));
    const textbox = await screen.findByLabelText(/Paste the ad/i);
    fireEvent.change(textbox, { target: { value: 'Call 555-123-4567 for your miracle cure, MRN: ABC12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Extract claims' }));
    fireEvent.click(await screen.findByRole('button', { name: /Send to verification/ }));

    const review = await screen.findByLabelText('review before sending', { selector: 'section' });
    // Patient identifier (MRN) fails closed: alert + send disabled.
    const alert = await within(review).findByRole('alert');
    expect(alert).toHaveTextContent(/patient information isn't permitted/i);
    expect(alert).toHaveTextContent('medical record number');
    // Contact info (phone) warns but does not block by itself.
    expect(within(review).getByText(/Possible personal info detected: phone number/)).toBeInTheDocument();
    expect(within(review).getByRole('button', { name: /Send 1 claim for checking/ })).toBeDisabled();
    fireEvent.click(within(review).getByRole('button', { name: 'Redact flagged text' }));
    const sendBtn = within(review).getByRole('button', { name: /Send 1 claim for checking/ });
    expect(sendBtn).toBeEnabled();
    fireEvent.click(sendBtn);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const sentBody = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [unknown, RequestInit])[1].body));
    expect(sentBody.claims[0].text).toContain('[redacted: phone]');
    expect(sentBody.claims[0].text).toContain('[redacted: mrn]');
    expect(sentBody.claims[0].text).not.toContain('555-123-4567');
  });

  it('review step intercepts every capture path, including media claims, before anything is sent', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/verify')) {
        return new Response(JSON.stringify(scanFixture), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    fireEvent.click(consentCheckbox());

    // Media path: Upload tab with an image file through the mock adapter.
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    // The upload validator sniffs real magic bytes, so use a genuine PNG signature.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
    fireEvent.change(input, { target: { files: [new File([png], 'ad.png', { type: 'image/png' })] } });
    const send = await screen.findByRole('button', { name: /Send to verification/ }, { timeout: 8000 });
    fireEvent.click(send);

    // The universal wrapper (App.onClaims) routes ALL source types through
    // the review step; no fetch may fire before the user confirms there.
    await screen.findByLabelText('review before sending', { selector: 'section' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
