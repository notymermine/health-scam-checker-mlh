// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTesseractOcr, SAME_ORIGIN_TESSERACT_PATHS } from './tesseractOcr';
import { FIXTURE_LABEL_PNG_BASE64 } from './fixtureLabelPng';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// These tests run the REAL OCR engine on a synthetic label image. No mocks:
// if the engine stops reading text, they fail. Node has no browser Blob path
// in tesseract.js, so the engine call uses a Buffer; the browser adapter
// interface stays Blob (cast at the call site is the node-test seam).

const fixtureBuffer = Buffer.from(FIXTURE_LABEL_PNG_BASE64, 'base64');

function localOcr() {
  // Hermetic: language data from node_modules, not the CDN.
  return createTesseractOcr({
    langPath: path.join(HERE, '../../node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    gzip: true,
  });
}

describe('tesseract on-device OCR adapter', () => {
  it('declares itself real and on-device', () => {
    const ocr = localOcr();
    expect(ocr.mock).toBe(false);
    expect(ocr.sendsMediaOffDevice).toBe(false);
    expect(ocr.id).toBe('tesseract-on-device');
  });

  it('serves every model asset same-origin (no CDN)', () => {
    for (const value of Object.values(SAME_ORIGIN_TESSERACT_PATHS)) {
      if (typeof value === 'string') {
        expect(value.startsWith('/')).toBe(true);
        expect(value).not.toMatch(/https?:/);
      }
    }
  });

  it('actually reads the claim text out of a label image', async () => {
    const ocr = localOcr();
    const transcript = await ocr.recognize(fixtureBuffer as unknown as Blob);
    expect(transcript.mock).toBe(false);
    expect(transcript.provider).toContain('on-device');
    expect(transcript.text).toContain('ExampleSlim Tea cures type 2 diabetes');
    expect(transcript.text).toContain('Dr. Jordan Example');
    expect(transcript.text).toContain('turmeric');
    expect(transcript.confidence).toBeGreaterThan(0.5);
  }, 120_000);

  it('returns no invented text for a blank image', async () => {
    const ocr = localOcr();
    // 8x8 white PNG.
    const blank = Buffer.from(
      // 64x64 solid-white PNG generated for this test.
      'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAATUlEQVR42u3PQQ0AAAgEILV/5zOFDzdoQCepz6aeExAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELi3cqoDfaKuZM4AAAAASUVORK5CYII=',
      'base64',
    );
    const transcript = await ocr.recognize(blank as unknown as Blob);
    expect(transcript.text.trim().length).toBeLessThan(10);
  }, 120_000);
});
