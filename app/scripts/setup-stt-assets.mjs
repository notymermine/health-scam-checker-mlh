#!/usr/bin/env node
// Downloads the whisper-tiny.en (quantized) model files from Hugging Face
// into public/stt/ so on-device transcription is served same-origin
// (transformers.js otherwise fetches models from huggingface.co at runtime).
// Free, no API key. Run by `npm run setup:stt` and via postinstall.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = 'https://huggingface.co/onnx-community/whisper-tiny.en/resolve/main';
const files = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];
for (const rel of files) {
  const to = join(root, 'public', 'stt', 'onnx-community', 'whisper-tiny.en', rel);
  if (existsSync(to) && statSync(to).size > 100) { console.log(`stt asset present: ${rel}`); continue; }
  const res = await fetch(`${base}/${rel}`);
  if (!res.ok) throw new Error(`download failed ${res.status}: ${rel}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error(`suspiciously small stt asset: ${rel}`);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, buf);
  console.log(`stt asset: ${rel} (${buf.length} bytes)`);
}
// onnxruntime-web resolves its WASM runtime from a CDN by default; copy the
// runtime files from the installed package so transcription stays same-origin.
const ortDist = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const ortOut = join(root, 'public', 'stt', 'ort');
mkdirSync(ortOut, { recursive: true });
for (const name of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.asyncify.wasm', 'ort-wasm-simd-threaded.asyncify.mjs']) {
  const from = join(ortDist, name);
  const to = join(ortOut, name);
  if (!existsSync(from)) throw new Error(`onnxruntime-web runtime file missing: ${name}`);
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) {
    writeFileSync(to, readFileSync(from));
    console.log(`ort runtime: ${name} (${statSync(to).size} bytes)`);
  }
}
console.log('on-device STT assets ready (same-origin under /stt/)');
