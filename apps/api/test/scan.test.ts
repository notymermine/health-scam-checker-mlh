import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AdapterError, createOcrFallback } from "../../../packages/multimodal-capture/dist/index.js";
import { isVeriHealthScan, scanProblems } from "../src/contract.ts";
import { MAX_IMAGE_BYTES, scanImage } from "../src/scan.ts";
import { captureWith, mockCapture, PNG, png, recordingEngines, textOcr } from "./helpers.ts";

const signal = () => new AbortController().signal;

describe("POST /api/scan pipeline", () => {
  it("reads the claim, passes the product to all three checks and returns a contract-valid scan", async () => {
    const { engines, calls } = recordingEngines();
    const outcome = await scanImage(png(), "screenshot", { capture: captureWith(), engines }, signal());
    assert.equal(outcome.status, 200);
    const scan = outcome.body as unknown as Record<string, unknown>;
    assert.deepEqual(scanProblems(scan), []);
    assert.ok(isVeriHealthScan(scan));
    assert.deepEqual(scan["product"], { name: "NeuroVive Focus", certainty: "inferred", declaredCategory: "dietary_supplement" });
    assert.equal((scan["capturedClaims"] as { text: string }[])[0]!.text, "NeuroVive cures memory loss in 14 days");
    assert.equal(calls.regulatory[0]?.name, "NeuroVive Focus");
    assert.equal(calls.complaints[0]?.declaredCategory, "dietary_supplement");
    assert.deepEqual(calls.clinical[0], { ingredients: ["ginkgo biloba", "turmeric"], productName: "NeuroVive Focus" });
    assert.equal((scan["processing"] as { ocr: string }).ocr, "vlm:test");
  });

  it("never returns image bytes or people's names", async () => {
    const outcome = await scanImage(png(), "camera", { capture: captureWith(), engines: recordingEngines().engines }, signal());
    const json = JSON.stringify(outcome.body);
    assert.ok(!json.includes("promoterName"));
    assert.ok(!json.includes("Alex Example"));
    assert.ok(!json.includes(Buffer.from(PNG).toString("base64")));
    assert.equal((outcome.body as { source: string }).source, "camera");
  });

  it("doesn't run real lookups on sample text, and labels it as sample", async () => {
    const { engines, calls } = recordingEngines();
    const outcome = await scanImage(png(), "screenshot", { capture: mockCapture(), engines }, signal());
    assert.equal(outcome.status, 200);
    const scan = outcome.body as unknown as Record<string, unknown>;
    assert.equal((scan["processing"] as { mock: boolean }).mock, true);
    assert.equal(scan["regulatoryCheck"], undefined);
    assert.equal(calls.regulatory.length + calls.complaints.length + calls.clinical.length, 0);
  });

  it("still runs the checks when no product is found, so they can say so", async () => {
    const { engines, calls } = recordingEngines();
    const capture = captureWith(textOcr("This tea cures diabetes in 7 days.", []));
    const outcome = await scanImage(png(), "screenshot", { capture, engines }, signal());
    assert.equal(outcome.status, 200);
    assert.equal(calls.regulatory[0], undefined);
    assert.equal(calls.complaints[0], undefined);
    assert.equal((outcome.body as { product?: unknown }).product, undefined);
  });

  it("rejects HEIC, empty and oversized images with clear statuses", async () => {
    const deps = { capture: captureWith(), engines: recordingEngines().engines };
    const heic = new Blob([new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0])], { type: "image/heic" });
    const heicOutcome = await scanImage(heic, "camera", deps, signal());
    assert.equal(heicOutcome.status, 415);
    assert.match(String((heicOutcome.body as { message?: string }).message), /Convert the photo to JPEG or PNG/);
    assert.equal((await scanImage(new Blob([], { type: "image/png" }), "camera", deps, signal())).status, 400);
    const big = new Blob([PNG, new Uint8Array(MAX_IMAGE_BYTES)], { type: "image/png" });
    assert.equal((await scanImage(big, "camera", deps, signal())).status, 413);
  });

  it("maps a provider rate limit to 429 and a failed read to 502", async () => {
    const failing = (status: number) => ({
      ...textOcr(),
      recognize: async () => Promise.reject(new AdapterError("provider error", status)),
    });
    const deps = (status: number) => ({ capture: captureWith(failing(status)), engines: recordingEngines().engines });
    assert.equal((await scanImage(png(), "screenshot", deps(429), signal())).status, 429);
    assert.equal((await scanImage(png(), "screenshot", deps(500), signal())).status, 502);
  });

  it("records which providers failed before one answered", async () => {
    const down = { ...textOcr(), id: "vlm:down", recognize: async () => Promise.reject(new AdapterError("down", 503)) };
    const chain = createOcrFallback([down, textOcr()], {
      onFallback: (adapter) => failed.push(adapter.id),
    });
    const failed: string[] = [];
    const capture = {
      ...captureWith(chain),
      async track<T>(work: () => Promise<T>) {
        return { result: await work(), fallbacks: failed };
      },
    };
    const outcome = await scanImage(png(), "screenshot", { capture, engines: recordingEngines().engines }, signal());
    assert.deepEqual((outcome.body as { processing: { fallbacks?: string[] } }).processing.fallbacks, ["vlm:down"]);
    assert.match(outcome.log, /after vlm:down failed/);
  });
});
