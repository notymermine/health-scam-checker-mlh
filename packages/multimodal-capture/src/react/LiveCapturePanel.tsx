import { useEffect, useId, useRef } from "react";
import { isActiveState } from "../capture/session.js";
import { describeProcessing, KIND_COPY, REVOKED_NOTE, statusText } from "./copy.js";
import { useLiveCapture, type UseLiveCaptureOptions } from "./useLiveCapture.js";

export type LiveCapturePanelProps = UseLiveCaptureOptions;

/** Consent, preview and start / pause / stop / revoke controls for the camera or screen. */
export function LiveCapturePanel(props: LiveCapturePanelProps) {
  const { kind, pipeline } = props;
  // Camera defaults to manual stills (reading a label); screen samples automatically.
  const intervalMs = props.intervalMs !== undefined ? props.intervalMs : kind === "camera" ? null : 2000;
  const capture = useLiveCapture({ ...props, intervalMs });
  const { state, consented, stream, error } = capture.snapshot;
  const active = isActiveState(state);
  const copy = KIND_COPY[kind];
  const consentId = useId();
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  const note = describeProcessing(kind === "screen" ? [pipeline.ocr, pipeline.stt] : [pipeline.ocr]);
  const status = statusText(kind, state, consented, capture.stats, capture.pending, capture.lastFrame);

  return (
    <section className="mc-panel" aria-label={copy.title}>
      <p className="mc-note">{note}</p>

      <div className="mc-consent">
        <input
          id={consentId}
          type="checkbox"
          checked={consented}
          disabled={active}
          onChange={(event) => capture.setConsent(event.target.checked)}
        />
        <label htmlFor={consentId}>{copy.consent}</label>
      </div>

      <div className="mc-preview" data-state={state}>
        {stream ? (
          <video ref={videoRef} autoPlay muted playsInline aria-label={`${copy.title} preview`} />
        ) : (
          <span className="mc-preview-empty">{copy.placeholder}</span>
        )}
        {state === "paused" && <span className="mc-badge">Paused</span>}
      </div>

      <div className="mc-controls" role="group" aria-label={`${copy.title} controls`}>
        {!active && (
          <button type="button" className="mc-primary" onClick={capture.start} disabled={!consented}>
            {copy.start}
          </button>
        )}
        {state === "requesting" && (
          <button type="button" disabled>
            Waiting for permission…
          </button>
        )}
        {state === "live" && (
          <button type="button" className={kind === "camera" ? "mc-primary" : undefined} onClick={() => void capture.captureNow()}>
            Capture frame
          </button>
        )}
        {state === "live" && (
          <button type="button" onClick={capture.pause}>
            Pause
          </button>
        )}
        {state === "paused" && (
          <button type="button" className="mc-primary" onClick={capture.resume}>
            Resume
          </button>
        )}
        {active && (
          <button type="button" onClick={capture.stop}>
            Stop
          </button>
        )}
        <button type="button" className="mc-danger" onClick={capture.revoke} disabled={!consented && !active}>
          Revoke access
        </button>
      </div>

      {status && (
        <p className="mc-status" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="mc-error" role="alert">
          {error.message}
        </p>
      )}
      {state === "revoked" && <p className="mc-note">{REVOKED_NOTE}</p>}
    </section>
  );
}
