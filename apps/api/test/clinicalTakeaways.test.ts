import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeClinicalTakeaways } from "../src/clinicalTakeaways.ts";
import type { CheckFinding } from "../src/types.ts";

const finding: CheckFinding = {
  status: "insufficient_evidence",
  summary: "One trial retrieved. No quality appraisal.",
  limitations: ["The study was small."],
  evidence: [
    {
      sourceId: "PMID:123",
      excerpt:
        "A small trial compared the ingredient with placebo in 20 adults. The authors reported uncertain results.",
      retrievedAt: "2026-11-08",
    },
  ],
};
const providers = [
  {
    name: "test",
    baseUrl: "https://model.invalid",
    model: "test",
    keys: ["not-a-real-key"],
  },
];
const points = [
  {
    text: "A small study compared an ingredient with a placebo in adults.",
    sourceIds: ["PMID:123"],
  },
  {
    text: "The researchers reported uncertain results.",
    sourceIds: ["PMID:123"],
  },
  {
    text: "Study quality has not been appraised, so confidence remains limited.",
    sourceIds: ["PMID:123"],
  },
];
function response(data: unknown): typeof fetch {
  return (async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(data) } }],
    })) as typeof fetch;
}

test("returns exactly three short, cited points without changing the clinical finding", async () => {
  const before = JSON.stringify(finding);
  const result = await summarizeClinicalTakeaways(
    finding,
    { appraised: false },
    providers,
    { fetch: response({ points }) },
  );
  assert.equal(result?.origin, "ai");
  assert.deepEqual(result?.points, points);
  assert.equal(JSON.stringify(finding), before);
});
test("rejects missing citations, invented sources, duplicate points, and the wrong count", async () => {
  for (const bad of [
    points.slice(0, 2),
    [...points, points[0]],
    [points[0], points[0], points[2]],
    [{ ...points[0], sourceIds: ["PMID:invented"] }, ...points.slice(1)],
    [{ ...points[0], sourceIds: [] }, ...points.slice(1)],
    [{ ...points[0], text: "x".repeat(241) }, ...points.slice(1)],
  ]) {
    assert.equal(
      await summarizeClinicalTakeaways(finding, {}, providers, {
        fetch: response({ points: bad }),
      }),
      undefined,
    );
  }
});
test("does not contact a model without source text or providers", async () => {
  let calls = 0;
  const unexpected = (async () => {
    calls++;
    throw new Error("must not fetch");
  }) as typeof fetch;
  assert.equal(
    await summarizeClinicalTakeaways(
      { ...finding, evidence: [] },
      {},
      providers,
      { fetch: unexpected },
    ),
    undefined,
  );
  assert.equal(
    await summarizeClinicalTakeaways(finding, {}, [], { fetch: unexpected }),
    undefined,
  );
  assert.equal(
    await summarizeClinicalTakeaways(
      {
        ...finding,
        evidence: [{ ...finding.evidence[0]!, excerpt: "x".repeat(8001) }],
      },
      {},
      providers,
      { fetch: unexpected },
    ),
    undefined,
  );
  assert.equal(calls, 0);
});
test("provider failure and cancellation leave the factual fallback available", async () => {
  assert.equal(
    await summarizeClinicalTakeaways(finding, {}, providers, {
      fetch: (async () => new Response(null, { status: 503 })) as typeof fetch,
    }),
    undefined,
  );
  assert.equal(
    await summarizeClinicalTakeaways(finding, {}, providers, {
      signal: AbortSignal.abort(),
      fetch: response({ points }),
    }),
    undefined,
  );
});
