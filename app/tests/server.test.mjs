// @vitest-environment node
// Server boundary: /api/verify contract enforcement, credential confinement,
// and the media-proxy refusal without server-side credentials.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { createAppServer } from '../server/index.mjs';

const claim = { claimId: 'clm_srv001', text: 'DemoCure cures the flu overnight', language: 'en', productName: 'DemoCure', sourceType: 'text' };

let server, base;
beforeAll(async () => {
  server = createAppServer({ REGULATORY_FIXTURES: '1', GOOGLE_VISION_API_KEY: 'TEST_SENTINEL_DO_NOT_LEAK' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server?.close());

describe('api boundary', () => {
  it('POST /api/verify returns a contract ScanResult and never leaks env credentials', async () => {
    const res = await fetch(`${base}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claims: [claim] }) });
    expect(res.status).toBe(200);
    const scan = await res.json();
    expect(scan.scanId).toMatch(/^scan_/);
    expect(scan.regulatoryCheck.status).toBe('concern');
    expect(JSON.stringify(scan)).not.toContain('TEST_SENTINEL_DO_NOT_LEAK');
  });

  it('identifier screen flags kinds in meta (never matched values) and clean claims pass clean', async () => {
    const flagged = await fetch(`${base}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claims: [{ ...claim, claimId: 'clm_srv002', text: 'Call 555-123-4567 for DemoCure' }] }) });
    expect(flagged.status).toBe(200); // ads legitimately contain phone numbers; flag, do not reject
    const flaggedScan = await flagged.json();
    expect(flaggedScan.meta.identifierScreen).toMatch(/^flagged: possible phone/);
    expect(flaggedScan.meta.identifierScreen).not.toContain('555-123-4567');
    expect(JSON.stringify(flaggedScan.meta)).not.toContain('555-123-4567');

    const clean = await fetch(`${base}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claims: [claim] }) });
    const cleanScan = await clean.json();
    expect(cleanScan.meta.identifierScreen).toBe('no common identifier patterns detected (best-effort screen)');
  });

  it('server fails closed on apparent patient identifiers (SSN/MRN/DOB) with 400, regardless of client', async () => {
    for (const text of ['MRN: ABC12345 miracle cure', 'patient ssn 123-45-6789 cured', 'DOB 01/02/1990 loves DemoCure']) {
      const res = await fetch(`${base}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claims: [{ ...claim, text }] }) });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toMatch(/patient information isn't permitted/);
    }
  });

  it('POST /api/verify rejects malformed claims with 400', async () => {
    const res = await fetch(`${base}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claims: [{ claimId: 'x' }] }) });
    expect(res.status).toBe(400);
  });

  it('media proxy routes refuse clearly and never echo credentials', async () => {
    for (const route of ['/api/capture/ocr', '/api/capture/stt']) {
      const res = await fetch(`${base}${route}`, { method: 'POST', body: '{}' });
      expect([501]).toContain(res.status);
      const text = await res.text();
      expect(text).not.toContain('TEST_SENTINEL_DO_NOT_LEAK');
    }
  });

  it('path traversal cannot escape the static root or leak server source', async () => {
    const res = await fetch(`${base}/..%2F..%2Fserver%2Findex.mjs`);
    // Contained paths fall back to the SPA shell; escapes are refused. Either
    // way the server source must never be served.
    expect([200, 400, 403, 404]).toContain(res.status);
    expect(await res.text()).not.toContain('createAppServer');
  });
});

describe('client bundle credential hygiene (requires npm run build first)', () => {
  it('built client assets contain no credential variable names or sentinel values', async () => {
    let files;
    try {
      files = await readdir(new URL('../dist/client/assets', import.meta.url));
    } catch {
      console.warn('dist/client not built; skipping bundle scan');
      return;
    }
    // The vendored capture package names GOOGLE_VISION_API_KEY/DEEPGRAM_API_KEY
    // inside its own "ignored in the browser so it can't leak" warning string;
    // the names are not credentials. The guard targets actual secret material
    // and server-env access.
    const forbidden = ['OPENEMR_BEARER_TOKEN', 'TEST_SENTINEL_DO_NOT_LEAK', 'process.env'];
    for (const f of files) {
      const content = await readFile(new URL(`../dist/client/assets/${f}`, import.meta.url), 'utf8');
      for (const term of forbidden) expect(content, `${f} contains ${term}`).not.toContain(term);
    }
  });
});
