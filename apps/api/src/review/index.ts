// The review layer: the last step before a scan is returned. A model checks the three checks
// against the product, interprets them for the product's category and rewrites them in plain
// words; code then verifies every sentence and applies only changes the rules allow:
// - status: never raised to "verified"; "concern" drops to "not_verified" only when every piece
//   of its evidence was set aside as being about something else; a supplement's missing FDA
//   approval becomes "not_applicable"; an FDA-flagged ingredient raises the FDA card to "concern";
// - evidence: items can be set aside (shown separately, with the reason), never added by the model;
// - text: no verdict, no personal advice, no links, no number the inputs don't contain.
// Without a model, or when it fails, the rules still apply and the engines' own wording stays.
import { chatJson, type ChatOptions, type Provider } from "../research/llm.ts";
import type { CheckFinding, EvidenceReference, ReviewPoint, ScanReview, VeriHealthScan } from "../types.ts";
import { canonicalIngredient } from "../research/verify.ts";
import { REVIEW_SYSTEM } from "./prompt.ts";
import {
  CATEGORY_CONTEXT,
  CHECK_NAMES,
  CHECKS,
  guardProblem,
  ingredientAlerts,
  nutrientAlerts,
  plainFallback,
  type Category,
  type CheckKey,
} from "./rules.ts";

export interface Reviewer {
  run(scan: VeriHealthScan, extra: { visibleText?: string }, signal: AbortSignal): Promise<VeriHealthScan>;
}

const FIELD: Record<CheckKey, "regulatoryCheck" | "complaintsCheck" | "clinicalEvidenceCheck"> = {
  regulatory: "regulatoryCheck",
  complaints: "complaintsCheck",
  clinical: "clinicalEvidenceCheck",
};

export function categoryOf(scan: VeriHealthScan): Category {
  const researched = scan.research?.category;
  if (researched?.confidence === "confirmed" && ["dietary_supplement", "otc_drug", "prescription_drug"].includes(researched.value)) {
    return researched.value as Category;
  }
  if (scan.product?.declaredCategory === "dietary_supplement") return "dietary_supplement";
  const classification = scan.regulatoryCheck?.details?.classification;
  if (classification === "dietary_supplement") return "dietary_supplement";
  if (classification === "otc_monograph" || classification === "otc_approved_drug") return "otc_drug";
  if (classification === "prescription_drug") return "prescription_drug";
  return "unknown";
}

const COMPLAINTS_MEANING =
  "Recalls and regulator actions are the main public record of problems with a maker. Finding none is not proof of safety.";

const QUESTIONS: Record<Category, string[]> = {
  dietary_supplement: [
    "Could this supplement interact with any medicines I take?",
    "Is there good evidence it helps with what the ad promises?",
  ],
  otc_drug: ["Is this medicine right alongside the other medicines I take?", "What is the most I should take in a day?"],
  prescription_drug: ["Why was this medicine advertised to me, and is it right for me?", "What side effects should I watch for?"],
  unknown: ["What exactly is in this product?", "Could it interact with any medicines I take?"],
};

/** Fixed rules first: they apply with or without a model. */
function applyRules(scan: VeriHealthScan, category: Category, changes: ScanReview["changes"]): ReviewPoint[] {
  const alerts: ReviewPoint[] = [];
  const regulatory = scan.regulatoryCheck;
  // The supplement rule: no FDA approval is expected, so a missing drug record is not a failure.
  const classification = regulatory?.details?.classification ?? "unknown";
  if (category === "dietary_supplement" && regulatory?.status === "not_verified" && (classification === "unknown" || classification === "dietary_supplement")) {
    changes.push({ check: "regulatory", from: "not_verified", to: "not_applicable", why: "Dietary supplements don't need FDA approval, so no drug approval record is expected." });
    scan.regulatoryCheck = { ...regulatory, status: "not_applicable", details: { ...regulatory.details, classification: "dietary_supplement" } } as typeof regulatory;
  }
  // FDA has acted against these ingredients: that is a regulatory concern whatever else was found.
  const ingredients = [...(scan.research?.ingredients.active.map((i) => i.name) ?? []), ...(scan.research?.ingredients.other ?? [])];
  for (const alert of ingredientAlerts(ingredients)) {
    const current = scan.regulatoryCheck;
    if (!current) break;
    const reference: EvidenceReference = { sourceId: `FDA on ${alert.name}`, sourceUrl: alert.url, excerpt: alert.text, retrievedAt: new Date().toISOString() };
    if (current.status !== "concern") changes.push({ check: "regulatory", from: current.status, to: "concern", why: `The product lists ${alert.name}. ${alert.text}` });
    scan.regulatoryCheck = { ...current, status: "concern", evidence: [reference, ...current.evidence] };
    alerts.push({ text: `It lists ${alert.name}. ${alert.text}`, sourceIds: [reference.sourceId], sources: [reference] });
  }
  // Amounts above an adult daily upper limit: a fact about the label, not a verdict, so no status changes.
  const actives = (scan.research?.ingredients.active ?? []).map((i) => ({ name: i.name, key: canonicalIngredient(i.name).key, ...(i.amount ? { amount: i.amount } : {}) }));
  for (const alert of nutrientAlerts(actives)) {
    const reference: EvidenceReference = { sourceId: `NIH on ${alert.name}`, sourceUrl: alert.url, excerpt: alert.text, retrievedAt: new Date().toISOString() };
    alerts.push({ text: alert.text, sourceIds: [reference.sourceId], sources: [reference] });
  }
  return alerts;
}

interface ModelCheck {
  reasonable?: unknown;
  problem?: unknown;
  summary?: unknown;
  limitations?: unknown;
  setAside?: unknown;
}
interface ModelReview {
  headline?: unknown;
  context?: unknown;
  checks?: Partial<Record<CheckKey, ModelCheck>>;
  keyPoints?: unknown;
  alerts?: unknown;
  questions?: unknown;
}

export async function reviewScan(
  input: VeriHealthScan,
  extra: { visibleText?: string },
  providers: Provider[],
  options: ChatOptions & { timeoutMs?: number } = {},
): Promise<VeriHealthScan> {
  const scan: VeriHealthScan = structuredClone(input);
  const category = categoryOf(scan);
  const rules = CATEGORY_CONTEXT[category];
  const changes: ScanReview["changes"] = [];
  const original = Object.fromEntries(
    CHECKS.map((k) => [k, { summary: scan[FIELD[k]]?.summary ?? "", limitations: [...(scan[FIELD[k]]?.limitations ?? [])] }]),
  ) as ScanReview["original"];
  const ruleAlerts = applyRules(scan, category, changes);

  // Evidence gets short ids the model can cite: E1, E2, … across the three checks.
  const ids = new Map<string, { check: CheckKey; index: number; sourceId: string }>();
  const checksPayload = Object.fromEntries(
    CHECKS.map((k) => {
      const finding = scan[FIELD[k]];
      return [k, finding ? {
        status: finding.status,
        summary: finding.summary,
        limitations: finding.limitations.slice(0, 5),
        // Small enough for a free tier's per-minute token budget (Groq: about 8,000).
        evidence: finding.evidence.slice(0, 8).map((e, index) => {
          const id = `E${ids.size + 1}`;
          ids.set(id, { check: k, index, sourceId: e.sourceId });
          return { id, source: e.sourceId, excerpt: (e.excerpt ?? "").slice(0, 220) };
        }),
      } : { status: "not run" }];
    }),
  );
  const r = scan.research;
  const payload = {
    product: {
      name: scan.product?.name ?? null,
      brand: r?.brand ?? null,
      makers: r?.makers ?? [],
      category,
      activeIngredients: (r?.ingredients.active ?? []).slice(0, 15).map((i) => `${i.name}${i.amount ? ` ${i.amount}` : ""}${i.confidence === "confirmed" ? "" : " (one source)"}`),
      otherIngredients: (r?.ingredients.other ?? []).slice(0, 10),
      textInImage: (extra.visibleText ?? "").slice(0, 600),
      nameConfirmed: scan.product?.certainty === "exact",
    },
    categoryRules: rules,
    alerts: ruleAlerts.map((a) => a.text),
    checks: checksPayload,
    clinicalCounts: scan.clinicalSummary ?? {},
  };
  const inputs = JSON.stringify(payload);
  const rejected: string[] = [];
  const ok = (text: unknown, max: number, label: string): string | null => {
    if (typeof text !== "string" || !text.trim()) return null;
    const t = text.trim().replace(/\s+/g, " ");
    const problem = t.length > max ? "too long" : guardProblem(t, inputs);
    if (problem) {
      rejected.push(`${label}: ${problem}`);
      return null;
    }
    return t;
  };

  let model: ModelReview | null = null;
  let provider: string | undefined;
  if (providers.length && !options.signal?.aborted) {
    const deadline = AbortSignal.timeout(options.timeoutMs ?? 15_000);
    try {
      const result = await chatJson<ModelReview>(
        providers,
        [{ role: "system", content: REVIEW_SYSTEM }, { role: "user", content: inputs }],
        { maxTokens: 2_200, ...options, signal: options.signal ? AbortSignal.any([options.signal, deadline]) : deadline },
      );
      model = result.data;
      provider = result.provider;
    } catch {
      // No model: the rules and the engines' own wording stand.
    }
  }

  const cites = (value: unknown): string[] | null => {
    if (!Array.isArray(value) || !value.length) return null;
    const out: string[] = [];
    for (const id of value) {
      if (id === "product") out.push("product");
      // Resolved from the id map, not the card: set-aside evidence has left the card by now.
      else if (typeof id === "string" && ids.has(id)) out.push(ids.get(id)!.sourceId);
      else return null; // a citation to nothing: the point is dropped
    }
    return [...new Set(out)];
  };
  const points = (value: unknown, label: string, limit: number): ReviewPoint[] =>
    (Array.isArray(value) ? value : []).flatMap((p: { text?: unknown; evidence?: unknown }, i) => {
      const text = ok(p?.text, 220, `${label} ${i + 1}`);
      const sourceIds = cites(p?.evidence);
      if (text && !sourceIds) rejected.push(`${label} ${i + 1}: cites evidence that wasn't supplied`);
      return text && sourceIds ? [{ text, sourceIds }] : [];
    }).slice(0, limit);

  const setAside: ScanReview["setAside"] = [];
  const checks = {} as ScanReview["checks"];
  for (const k of CHECKS) {
    const finding = scan[FIELD[k]];
    const m = model?.checks?.[k];
    const meaning = k === "regulatory" ? rules.regulatory : k === "clinical" ? rules.clinical : COMPLAINTS_MEANING;
    const reasonable = m?.reasonable !== false;
    const problem = reasonable ? null : ok(m?.problem, 240, `${k} problem`);
    checks[k] = { reasonable: reasonable || !problem, ...(problem ? { problem } : {}), meaning };
    if (!finding) continue;

    // Set-aside evidence: only ids on this card, each with a reason.
    const drop = new Map<number, string>();
    for (const item of Array.isArray(m?.setAside) ? (m!.setAside as { id?: unknown; reason?: unknown }[]) : []) {
      const target = typeof item?.id === "string" ? ids.get(item.id) : undefined;
      const reason = ok(item?.reason, 160, `${k} set-aside reason`);
      if (target?.check === k && reason) drop.set(target.index, reason);
    }
    const before = finding.evidence.length;
    for (const [index, reason] of drop) setAside.push({ check: k, reference: finding.evidence[index]!, reason });
    finding.evidence = finding.evidence.filter((_, i) => !drop.has(i));
    if (finding.status === "concern" && before > 0 && finding.evidence.length === 0 && !changes.some((c) => c.check === k && c.to === "concern")) {
      changes.push({ check: k, from: "concern", to: "not_verified", why: "Every record behind the concern was about a different product or firm." });
      finding.status = "not_verified";
    }

    const summary = ok(m?.summary, 420, `${k} summary`);
    finding.summary = summary ?? finding.summary;
    const limitations = (Array.isArray(m?.limitations) ? m!.limitations : []).map((l, i) => ok(l, 220, `${k} limitation ${i + 1}`)).filter((l): l is string => Boolean(l)).slice(0, 3);
    if (limitations.length) finding.limitations = limitations;
  }

  const fallbackPoints: ReviewPoint[] = CHECKS.flatMap((k) => {
    const f = scan[FIELD[k]];
    return f ? [{ text: `${CHECK_NAMES[k]}: ${plainFallback(f)}`, sourceIds: f.evidence.slice(0, 2).map((e) => e.sourceId) }] : [];
  });
  const name = scan.product?.name ?? r?.productName ?? r?.brand ?? "This product";
  const maker = r?.makers.find((m) => m.confidence === "confirmed")?.name;
  const keyPoints = points(model?.keyPoints, "key point", 4);
  const modelAlerts = points(model?.alerts, "alert", 3);
  const questions = (Array.isArray(model?.questions) ? model!.questions : [])
    .map((q, i) => ok(q, 160, `question ${i + 1}`))
    .filter((q): q is string => Boolean(q && q.endsWith("?")))
    .slice(0, 3);
  const review: ScanReview = {
    origin: model ? "ai" : "rules",
    ...(provider ? { provider } : {}),
    headline: ok(model?.headline, 200, "headline") ?? `${name}${maker ? `, made by ${maker}` : ""}.`,
    context: ok(model?.context, 360, "context") ?? rules.context,
    keyPoints: keyPoints.length >= 2 ? keyPoints : fallbackPoints,
    alerts: [...ruleAlerts, ...modelAlerts],
    questions: questions.length ? questions : QUESTIONS[category],
    checks,
    setAside,
    changes,
    original,
    rejected,
  };
  return { ...scan, review } as VeriHealthScan;
}

export function createReviewer(providers: Provider[]): Reviewer {
  return {
    // The review must never sink a scan: on any failure, the fixed rules alone still run.
    run: (scan, extra, signal) =>
      reviewScan(scan, extra, providers, { signal }).catch(() => reviewScan(scan, extra, [], { signal }).catch(() => scan)),
  };
}

export type { CheckFinding, ScanReview };
