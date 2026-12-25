#!/usr/bin/env node
// Copies the on-device OCR model assets out of node_modules into
// public/tesseract/ so the app serves them same-origin (tesseract.js v7
// otherwise fetches worker/core/lang data from cdn.jsdelivr.net). Run by
// `npm run setup:ocr` and via postinstall. Fails loudly if any asset is
// missing - a half-copied set would silently break on-device OCR.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'tesseract');
const assets = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract-core-lstm.wasm'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
];
for (const [src, dst] of assets) {
  const from = join(root, src);
  const to = join(out, dst);
  if (!existsSync(from)) throw new Error(`missing OCR asset: ${src} (npm install first)`);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  if (statSync(to).size < 1024) throw new Error(`suspiciously small OCR asset: ${dst}`);
  console.log(`ocr asset: ${dst} (${statSync(to).size} bytes)`);
}
console.log('on-device OCR assets ready (same-origin under /tesseract/)');
