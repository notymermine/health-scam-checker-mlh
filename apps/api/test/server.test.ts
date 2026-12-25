import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, describe, it } from "node:test";
import { createApi, type ApiConfig } from "../src/server.ts";
import type { Engines } from "../src/scan.ts";
import { captureWith, PNG, recordingEngines } from "./helpers.ts";

const servers: { close(): void }[] = [];
after(() => servers.forEach((s) => s.close()));

async function start(config: Partial<ApiConfig> = {}, engines: Engines = recordingEngines().engines) {
  const logs: string[] = [];
  const server = createApi({
    capture: captureWith(),
    engines,
    config: { lookups: "live", rateLimit: 100, timeoutMs: 60_000, log: (line) => logs.push(line), ...config },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const scan = (headers: Record<string, string> = {}, body: RequestInit["body"] = PNG) =>
    fetch(`${base}/api/scan`, { method: "POST", headers: { "content-type": "image/png", ...headers }, body });
  return { base, scan, logs };
}

describe("HTTP API", () => {
  it("serves a scan and logs only codes and timings, never the claim or product", async () => {
    const { scan, logs } = await start();
    const response = await scan();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok(((await response.json()) as { capturedClaims: unknown[] }).capturedClaims.length > 0);
    const log = logs.join("\n");
    assert.match(log, /POST \/api\/scan → 200/);
    assert.doesNotMatch(log, /NeuroVive|memory|Alex/);
  });

  it("reports what is configured without exposing keys", async () => {
    const { base } = await start();
    const health = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(health).sort(), ["checks", "mock", "notice", "ocr", "ok", "research", "tokenRequired"]);
    assert.equal(health.ocr, "vlm:test");
  });

  it("requires the demo token when one is set", async () => {
    const { scan } = await start({ token: "demo-123" });
    assert.equal((await scan()).status, 401);
    assert.equal((await scan({ authorization: "Bearer demo-123" })).status, 200);
  });

  it("rate-limits each device", async () => {
    const { scan } = await start({ rateLimit: 2 });
    assert.equal((await scan({ "x-device-id": "phone-a" })).status, 200);
    assert.equal((await scan({ "x-device-id": "phone-a" })).status, 200);
    const third = await scan({ "x-device-id": "phone-a" });
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get("retry-after")) > 0);
    assert.equal((await scan({ "x-device-id": "phone-b" })).status, 200);
  });

  it("refuses bodies over 10 MB and unsupported images", async () => {
    const { scan } = await start();
    assert.equal((await scan({}, new Uint8Array(10 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await scan({ "content-type": "image/gif" }, new TextEncoder().encode("GIF89a"))).status, 415);
  });

  it("gives up after the time budget instead of hanging", async () => {
    const hanging: Engines = {
      ...recordingEngines().engines,
      clinical: (_input, signal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))),
    };
    const { scan, logs } = await start({ timeoutMs: 150 }, hanging);
    const response = await scan();
    assert.equal(response.status, 504);
    assert.match(((await response.json()) as { message: string }).message, /60 seconds/);
    assert.match(logs.join("\n"), /→ 504/);
  });

  it("allows the local web previews but no other origins", async () => {
    const { base } = await start();
    const preflight = (origin: string) =>
      fetch(`${base}/api/scan`, { method: "OPTIONS", headers: { origin, "access-control-request-method": "POST" } });
    assert.equal((await preflight("http://localhost:8081")).headers.get("access-control-allow-origin"), "http://localhost:8081");
    assert.equal((await preflight("https://evil.example")).headers.get("access-control-allow-origin"), null);
  });

  it("serves text recognition for the capture package's web demo", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/api/capture/ocr`, { method: "POST", headers: { "content-type": "image/png" }, body: PNG });
    assert.equal(response.status, 200);
    assert.equal(((await response.json()) as { provider: string }).provider, "vlm:test");
  });
});
