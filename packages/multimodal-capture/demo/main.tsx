import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createCapturePipeline, resolveAdapters, type CapturedClaim } from "../src/index.js";
import { MultimodalCapture } from "../src/react/index.js";
import "../src/react/capture.css";

interface Health {
  ocr: string;
  mock: boolean;
  notice: string;
}

/**
 * Text recognition runs in the VeriHealth API (apps/api), reached through Vite's
 * /api proxy. If the API isn't running, the demo uses on-page sample text and says so.
 */
function Demo() {
  const [health, setHealth] = useState<Health | null | undefined>(undefined);
  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? (r.json() as Promise<Health>) : null))
      .then(setHealth, () => setHealth(null));
  }, []);

  const pipeline = useMemo(() => {
    if (health === undefined) return null;
    // Provider keys never reach the browser: only the API's endpoint is used here.
    const { ocr, stt, warnings } = resolveAdapters(health ? { CAPTURE_OCR_ENDPOINT: "/api/capture/ocr" } : {});
    for (const warning of warnings) console.info(`[capture] ${warning}`);
    return createCapturePipeline({ ocr, stt });
  }, [health]);
  const [handoff, setHandoff] = useState<CapturedClaim[] | null>(null);

  if (!pipeline) return <p>Connecting to the VeriHealth API…</p>;
  return (
    <>
      <p data-testid="api-status" style={{ margin: 0, fontSize: 14 }}>
        {health
          ? `Text recognition: ${health.ocr}${health.mock ? " (sample text: the API has no OCR keys)" : ""}. ${health.notice}`
          : "The VeriHealth API isn't running, so images get sample text. Start it with `npm run dev` in apps/api."}
      </p>
      <MultimodalCapture pipeline={pipeline} onClaims={(claims) => setHandoff(claims)} />
      {handoff && (
        <section aria-label="Hand-off payload">
          <h2 style={{ fontSize: "1rem" }}>CapturedClaim[] handed to verification</h2>
          <pre data-testid="handoff">{JSON.stringify(handoff, null, 2)}</pre>
        </section>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
