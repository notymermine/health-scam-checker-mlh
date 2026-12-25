import type { ExtractedClaim, FieldEvidence, OptionalClaimField } from "../types.js";
import { REASON_TEXT } from "./copy.js";

export interface ClaimReviewProps {
  items: readonly ExtractedClaim[];
  isIncluded: (item: ExtractedClaim) => boolean;
  onToggle: (item: ExtractedClaim, include: boolean) => void;
  onAccept: (item: ExtractedClaim, field: OptionalClaimField) => void;
}

const SOURCE_LABEL = { image: "Image", audio: "Audio", video: "Video", screen: "Screen", text: "Text" } as const;

function statusLabel(item: ExtractedClaim): string {
  if (item.status === "uncertain") return "Needs review";
  return item.wording.basis === "quoted" ? "Exact quote" : "Exact wording";
}

/** Lists extracted claims, separating exact extraction from inference. */
export function ClaimReview({ items, isIncluded, onToggle, onAccept }: ClaimReviewProps) {
  if (items.length === 0) return <p className="mc-empty">No claims yet.</p>;
  return (
    <ul className="mc-claims">
      {items.map((item) => {
        const { claim } = item;
        const included = isIncluded(item);
        return (
          <li key={claim.claimId} className="mc-claim" data-status={item.status}>
            <div className="mc-claim-head">
              <label className="mc-include">
                <input type="checkbox" checked={included} onChange={(event) => onToggle(item, event.target.checked)} />
                <span>Include</span>
              </label>
              <span className="mc-tag" data-status={item.status}>
                {statusLabel(item)}
              </span>
              {item.transcript.mock && <span className="mc-tag" data-status="mock">Sample text</span>}
              <span className="mc-meta">
                {SOURCE_LABEL[claim.sourceType]} · {claim.language === "und" ? "language unknown" : claim.language}
              </span>
            </div>
            <blockquote className="mc-quote" {...(claim.language !== "und" ? { lang: claim.language } : {})}>
              {claim.text}
            </blockquote>
            {item.reasons.length > 0 && (
              <ul className="mc-reasons">
                {item.reasons.map((reason) => (
                  <li key={reason}>{REASON_TEXT[reason]}</li>
                ))}
              </ul>
            )}
            <dl className="mc-fields">
              <Field label="Product" evidence={item.fields.productName ? [item.fields.productName] : []} onAccept={() => onAccept(item, "productName")} />
              <Field label="Promoter" evidence={item.fields.promoterName ? [item.fields.promoterName] : []} onAccept={() => onAccept(item, "promoterName")} />
              <Field label="Ingredients" evidence={item.fields.ingredientNames} onAccept={() => onAccept(item, "ingredientNames")} />
            </dl>
          </li>
        );
      })}
    </ul>
  );
}

function Field({ label, evidence, onAccept }: { label: string; evidence: readonly FieldEvidence[]; onAccept: () => void }) {
  const inferred = evidence.some((e) => e.certainty === "inferred");
  return (
    <div className="mc-field">
      <dt>{label}</dt>
      <dd>
        {evidence.length === 0 ? (
          <span className="mc-missing">Not found</span>
        ) : (
          <>
            <span>{evidence.map((e) => e.value).join(", ")}</span>{" "}
            <span className="mc-certainty" data-certainty={inferred ? "inferred" : evidence[0]!.certainty}>
              {inferred ? "inferred" : evidence[0]!.certainty === "user-confirmed" ? "confirmed" : "exact"}
            </span>
            {inferred && (
              <button type="button" className="mc-link" onClick={onAccept} aria-label={`Accept inferred ${label.toLowerCase()}`}>
                Accept
              </button>
            )}
          </>
        )}
      </dd>
    </div>
  );
}
