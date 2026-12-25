import { useCallback, useMemo, useState } from "react";
import { resolveAdapters } from "../adapters/resolve.js";
import { acceptInferredField, ClaimCollector, toCapturedClaims } from "../claims.js";
import type { CapturedClaim } from "../contract.js";
import { createCapturePipeline, type CapturePipeline } from "../pipeline.js";
import type { CaptureResult, ExtractedClaim, ExtractionIssue, OptionalClaimField } from "../types.js";
import { ClaimReview } from "./ClaimReview.js";
import { LiveCapturePanel } from "./LiveCapturePanel.js";
import { MediaUpload } from "./MediaUpload.js";
import { TextClaimInput } from "./TextClaimInput.js";
import type { LiveCaptureDeps } from "./useLiveCapture.js";

export type CaptureSource = "upload" | "camera" | "screen" | "text";

const SOURCE_LABELS: Record<CaptureSource, string> = {
  upload: "Upload",
  camera: "Camera",
  screen: "Screen",
  text: "Text",
};

export interface MultimodalCaptureProps {
  /** Defaults to mock adapters. Keep it stable (memoise it). */
  pipeline?: CapturePipeline;
  sources?: readonly CaptureSource[];
  /** Called with the claims the user chose to send, in the shared contract shape. */
  onClaims?: (claims: CapturedClaim[], items: ExtractedClaim[]) => void;
  submitLabel?: string;
  /** Overrides for tests or custom devices. */
  live?: LiveCaptureDeps;
}

/**
 * Complete capture UI: pick a source, capture, review exact vs. inferred
 * extraction, then hand chosen claims to `onClaims`. Only the visible source
 * is mounted, so switching away from the camera or screen releases it.
 */
export function MultimodalCapture({
  pipeline: provided,
  sources = ["upload", "camera", "screen", "text"],
  onClaims,
  submitLabel = "Send to verification",
  live,
}: MultimodalCaptureProps) {
  const pipeline = useMemo(() => provided ?? createCapturePipeline(resolveAdapters({})), [provided]);
  const [collector] = useState(() => new ClaimCollector());
  const [items, setItems] = useState<ExtractedClaim[]>([]);
  const [issues, setIssues] = useState<ExtractionIssue[]>([]);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [source, setSource] = useState<CaptureSource>(sources[0] ?? "upload");
  const [sent, setSent] = useState<number | null>(null);

  const onResult = useCallback(
    (result: CaptureResult) => {
      collector.add(result.claims);
      setItems(collector.list());
      setIssues(result.issues);
      setSent(null);
    },
    [collector],
  );

  const isIncluded = (item: ExtractedClaim) => overrides.get(item.claim.claimId) ?? item.status === "exact";
  const chosen = items.filter(isIncluded);

  const onAccept = (item: ExtractedClaim, field: OptionalClaimField) => {
    collector.update(acceptInferredField(item, field));
    setItems(collector.list());
  };

  const clear = () => {
    collector.clear();
    setItems([]);
    setIssues([]);
    setOverrides(new Map());
    setSent(null);
  };

  const mocked = [pipeline.ocr.mock && "text recognition", pipeline.stt.mock && "speech-to-text"].filter(Boolean);
  const mockedResults = [pipeline.ocr.mock && "image", pipeline.stt.mock && "audio"].filter(Boolean);

  return (
    <div className="mc-root">
      {mocked.length > 0 && (
        <p className="mc-banner" role="note">
          <strong>Demo mode.</strong> No {mocked.join(" or ")} service is configured, so {mockedResults.join(" and ")}{" "}
          results are hardcoded sample text, not read from your media.
        </p>
      )}

      <div className="mc-tabs" role="tablist" aria-label="Capture source">
        {sources.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={source === s}
            className="mc-tab"
            onClick={() => setSource(s)}
          >
            {SOURCE_LABELS[s]}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label={SOURCE_LABELS[source]}>
        {source === "upload" && <MediaUpload pipeline={pipeline} onResult={onResult} />}
        {source === "text" && <TextClaimInput pipeline={pipeline} onResult={onResult} />}
        {(source === "camera" || source === "screen") && (
          <LiveCapturePanel key={source} kind={source} pipeline={pipeline} onResult={onResult} {...live} />
        )}
      </div>

      {issues.length > 0 && (
        <ul className="mc-issues" aria-label="Latest capture">
          {issues.map((i) => (
            <li key={i.code}>{i.message}</li>
          ))}
        </ul>
      )}

      <section className="mc-review" aria-label="Extracted claims">
        <div className="mc-review-head">
          <h2>Extracted claims</h2>
          {items.length > 0 && (
            <button type="button" className="mc-link" onClick={clear}>
              Clear all
            </button>
          )}
        </div>
        <ClaimReview
          items={items}
          isIncluded={isIncluded}
          onToggle={(item, include) => setOverrides((prev) => new Map(prev).set(item.claim.claimId, include))}
          onAccept={onAccept}
        />
        {items.length > 0 && (
          <div className="mc-controls">
            <button
              type="button"
              className="mc-primary"
              disabled={chosen.length === 0}
              onClick={() => {
                onClaims?.(toCapturedClaims(chosen, { includeUncertain: true }), chosen);
                setSent(chosen.length);
              }}
            >
              {submitLabel} ({chosen.length})
            </button>
            {sent !== null && (
              <span className="mc-status" role="status">
                Sent {sent} claim{sent === 1 ? "" : "s"}.
              </span>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
