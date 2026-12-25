import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApi, type ClinicalSummarizer } from "../src/server.ts";
import { captureWith, png, recordingEngines } from "./helpers.ts";
import type { VeriHealthScan } from "../src/types.ts";

async function scan(summarizeClinical: ClinicalSummarizer) {
  const server = createApi({
    capture: captureWith(),
    engines: recordingEngines().engines,
    summarizeClinical,
    reviewer: {
      run: async (scan) => ({
        ...scan,
        clinicalEvidenceCheck: {
          status: "concern",
          summary: "The final review found an important limitation.",
          evidence: [],
          limitations: ["Reviewed limitation."],
        },
      }),
    },
    config: { lookups: "off", rateLimit: 10, timeoutMs: 1000, log: () => {} },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/scan`, {
      method: "POST",
      body: png(),
      headers: { "content-type": "image/png" },
    });
    return {
      status: response.status,
      body: (await response.json()) as VeriHealthScan,
    };
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}
test("summary generation receives the final reviewed clinical finding", async () => {
  let seen = "";
  const response = await scan(async (finding) => {
    seen = finding.summary;
    return undefined;
  });
  assert.equal(response.status, 200);
  assert.equal(seen, "The final review found an important limitation.");
  assert.equal(response.body.clinicalEvidenceCheck?.status, "concern");
});
test("a failed reading summary does not discard the reviewed scan", async () => {
  const response = await scan(async () => {
    throw new Error("model unavailable");
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.clinicalEvidenceCheck?.status, "concern");
  assert.equal(response.body.clinicalSummary?.takeaways, undefined);
});
