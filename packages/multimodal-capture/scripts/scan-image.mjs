// Usage: npm run scan -- path/to/screenshot.png [--camera]
// Runs one image through the configured OCR (vision model, Google Vision or mock)
// and prints what Agent 04 would receive. Reads keys from .env.local.
import { readFile } from "node:fs/promises";
import { createCapturePipeline, resolveAdapters, toCapturedClaims, validateUpload } from "../dist/index.js";

const [path, flag] = process.argv.slice(2);
if (!path) {
  console.error("Usage: npm run scan -- <image> [--camera]");
  process.exit(2);
}

const file = new Blob([await readFile(path)]);
await validateUpload(file);
const { ocr, stt, warnings } = resolveAdapters(process.env, { isBrowser: false });
for (const warning of warnings.filter((w) => !w.includes("STT"))) console.error(`[capture] ${warning}`);

const result = await createCapturePipeline({ ocr, stt }).processImage(file, {
  sourceType: flag === "--camera" ? "image" : "screen",
});
console.log(
  JSON.stringify(
    {
      ocr: ocr.id,
      mock: result.mock,
      issues: result.issues.map((i) => i.code),
      product: result.product,
      claims: toCapturedClaims(result.claims, { includeUncertain: true }),
      review: result.claims.map((c) => ({ claimId: c.claim.claimId, status: c.status, reasons: c.reasons })),
    },
    null,
    2,
  ),
);
