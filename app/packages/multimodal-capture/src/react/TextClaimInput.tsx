import { useId, useState } from "react";
import type { CapturePipeline } from "../pipeline.js";
import type { CaptureResult } from "../types.js";

export interface TextClaimInputProps {
  pipeline: CapturePipeline;
  onResult: (result: CaptureResult) => void;
}

export function TextClaimInput({ pipeline, onResult }: TextClaimInputProps) {
  const [text, setText] = useState("");
  const id = useId();
  return (
    <form
      className="mc-panel"
      aria-label="Text"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onResult(pipeline.processText(text));
      }}
    >
      <label htmlFor={id} className="mc-label">
        Paste the ad, caption or post text
      </label>
      <textarea id={id} rows={5} value={text} onChange={(event) => setText(event.target.value)} />
      <div className="mc-controls">
        <button type="submit" className="mc-primary" disabled={!text.trim()}>
          Extract claims
        </button>
      </div>
    </form>
  );
}
