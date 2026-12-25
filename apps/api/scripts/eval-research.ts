// Live evaluation of the research agent against a hand-made baseline.
// Usage (from apps/api): node --env-file=../../packages/multimodal-capture/.env.local scripts/eval-research.ts <image> [baseline.json]
// Makes real calls (vision model, Exa, text model). Prints scores; never prints keys.
import { readFileSync } from "node:fs";
import { researchProduct, type Dossier } from "../src/research/index.ts";
import { providersFromEnv } from "../src/research/llm.ts";

const [imagePath, baselinePath = new URL("./fixtures/ferris-wheel.baseline.json", import.meta.url).pathname] = process.argv.slice(2);
if (!imagePath) throw new Error("usage: eval-research.ts <image> [baseline.json]");
const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as {
  brand: string; maker: string; category: string; active: string[]; other: string[]; variants: string[]; wrongEntities: string[];
};
const exaKey = process.env["EXA_API_KEY"];
if (!exaKey) throw new Error("EXA_API_KEY missing");

const bytes = readFileSync(imagePath);
const type = imagePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
const firecrawlKey = process.env["FIRECRAWL_API_KEY"]?.trim();
const dossier = await researchProduct(`data:${type};base64,${bytes.toString("base64")}`, {
  exaKey,
  providers: providersFromEnv(process.env),
  ...(firecrawlKey ? { firecrawlKey } : {}),
});

const low = (s: string) => s.toLowerCase();
const has = (values: string[], needle: string) => values.some((v) => low(v).includes(needle));
const activeNames = dossier.ingredients.active.flatMap((i) => [i.value, i.searchName]);
const otherNames = dossier.ingredients.other.map((i) => i.value);
const recall = (expected: string[], got: string[]) => {
  const found = expected.filter((e) => has(got, e));
  return { found: found.length, of: expected.length, missing: expected.filter((e) => !found.includes(e)) };
};
const factText = JSON.stringify({ makers: dossier.makers, ingredients: dossier.ingredients, warnings: dossier.warnings, regulatory: dossier.regulatoryMentions });
const keptUrls = dossier.sources.filter((s) => s.kept).map((s) => s.url);

const score = {
  brand: low(dossier.product?.brand ?? "") === baseline.brand,
  maker: dossier.makers.some((m) => m.confidence === "confirmed" && low(m.value).includes(baseline.maker)),
  category: dossier.category?.value === baseline.category && dossier.category.confidence === "confirmed",
  active: recall(baseline.active, activeNames),
  other: recall(baseline.other, otherNames),
  variants: recall(baseline.variants, dossier.variants.map((v) => v.value)),
  wrongEntityFacts: baseline.wrongEntities.filter((w) => low(factText).includes(w)),
  amountsBeyondBaseline: dossier.ingredients.active.filter((i) => i.amount).length,
  uncitedFacts: [...dossier.makers, ...dossier.ingredients.active, ...dossier.ingredients.other].filter((f) => f.sources.length === 0).length,
};

summarise(dossier);
console.log("\nSCORE vs manual baseline");
console.log(JSON.stringify(score, null, 2));
console.log(`\nkept ${keptUrls.length} of ${dossier.sources.length} pages, rejected ${dossier.rejected.length} extracted values; ${dossier.stats.searches} searches; ${dossier.stats.ms["total"]} ms`, dossier.stats.ms);

function summarise(d: Dossier) {
  const conf = (f: { confidence: string; sources: unknown[] }) => `${f.confidence === "confirmed" ? "✓" : "?"}${f.sources.length}`;
  console.log("identified:", d.identification.brand, "|", d.identification.productLine, "|", d.identification.variant, "| brand visible:", d.identification.brandVisible);
  console.log("product names:", d.product?.names.map((n) => `${n.value} ${conf(n)}`).join("; "));
  console.log("makers:", d.makers.map((m) => `${m.value} (${m.role ?? "?"}) ${conf(m)}`).join("; "));
  console.log("address:", d.address.map((a) => a.value).join("; "));
  console.log("category:", d.category ? `${d.category.value} ${conf(d.category)}` : "-");
  console.log("actives:", d.ingredients.active.map((i) => `${i.value}${i.amount ? ` [${i.amount}]` : ""} ${conf(i)}`).join("; "));
  console.log("other:", d.ingredients.other.map((i) => `${i.value} ${conf(i)}`).join("; "));
  console.log("variants:", d.variants.map((v) => v.value).join("; "));
  console.log("regulatory mentions:", d.regulatoryMentions.map((r) => `${r.value} <${r.sources[0]?.url}>`).join("; ") || "none");
  console.log("label:", d.label ? `${d.label.items.length} items from ${d.label.imageUrl.split("/").pop()?.split("?")[0]}` : "none");
  console.log("KEYS:", JSON.stringify(d.keys));
  console.log("kept pages:", d.sources.filter((s) => s.kept).map((s) => `${s.id}:${s.cls}:${new URL(s.url).hostname}${new URL(s.url).pathname.slice(0, 40)}`).join(" "));
  console.log("dropped pages:", d.sources.filter((s) => !s.kept).map((s) => `${new URL(s.url).hostname} (${s.reason})`).join("; ") || "none");
  console.log("rejected values:", d.rejected.map((r) => `${r.field}:${r.value} (${r.reason})`).join("; ") || "none");
  console.log("models:", d.stats.models.join(", "));
}
console.log(
  `RESULT ${JSON.stringify({
    brand: score.brand, maker: score.maker, category: score.category,
    active: `${score.active.found}/${score.active.of}`, other: `${score.other.found}/${score.other.of}`, variants: `${score.variants.found}/${score.variants.of}`,
    wrong: score.wrongEntityFacts.length, beyond: score.amountsBeyondBaseline, uncited: score.uncitedFacts,
    activesListed: dossier.ingredients.active.length, searches: dossier.stats.searches, footer: dossier.stats.footer ?? null, ms: dossier.stats.ms["total"], makers: dossier.makers.map((m) => m.value), clinicalKeys: dossier.keys.clinical.ingredients,
  })}`,
);
