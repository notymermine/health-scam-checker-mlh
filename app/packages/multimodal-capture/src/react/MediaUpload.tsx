import { useEffect, useRef, useState, type DragEvent } from "react";
import { UPLOAD_ACCEPT } from "../capture/upload.js";
import { CaptureError } from "../errors.js";
import type { CapturePipeline } from "../pipeline.js";
import type { CaptureResult } from "../types.js";
import { describeProcessing } from "./copy.js";

export interface MediaUploadProps {
  pipeline: CapturePipeline;
  onResult: (result: CaptureResult) => void;
}

/** File picker / drop zone for images, audio and video. Files are processed in memory and not kept. */
export function MediaUpload({ pipeline, onResult }: MediaUploadProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const handle = async (file: File | undefined) => {
    if (!file || busy) return;
    setError(null);
    setBusy(true);
    const current = new AbortController();
    controller.current = current;
    try {
      const result = await pipeline.processUpload(file, { signal: current.signal });
      if (!current.signal.aborted) onResult(result);
    } catch (cause) {
      if (!current.signal.aborted) setError(cause instanceof CaptureError ? cause.message : "The file couldn't be processed.");
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void handle(event.dataTransfer.files[0]);
  };

  return (
    <section className="mc-panel" aria-label="Upload">
      <p className="mc-note">{describeProcessing([pipeline.ocr, pipeline.stt])}</p>
      <label
        className={dragging ? "mc-drop is-dragging" : "mc-drop"}
        aria-busy={busy}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <input
          type="file"
          accept={UPLOAD_ACCEPT}
          disabled={busy}
          aria-label="Upload an image, audio or video file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = ""; // drop the input's reference to the file
            void handle(file);
          }}
        />
        <span className="mc-drop-title">{busy ? "Processing…" : "Choose or drop an image, audio or video file"}</span>
        <span className="mc-drop-hint">JPEG, PNG, WebP · MP3, WAV, M4A, OGG, FLAC · MP4, WebM, MOV</span>
      </label>
      {error && (
        <p className="mc-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
