import { CaptureError } from "../errors.js";

export type UploadKind = "image" | "audio" | "video";

const ALLOWED: Record<UploadKind, readonly string[]> = {
  image: ["image/jpeg", "image/png", "image/webp"],
  audio: [
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/x-m4a",
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/webm",
    "audio/ogg",
    "audio/flac",
    "audio/x-flac",
  ],
  video: ["video/mp4", "video/webm", "video/quicktime"],
};

/** Value for an `<input type="file" accept>` attribute. */
export const UPLOAD_ACCEPT = Object.values(ALLOWED).flat().join(",");

export const DEFAULT_MAX_UPLOAD_BYTES: Record<UploadKind, number> = {
  image: 20 * 1024 * 1024,
  audio: 200 * 1024 * 1024,
  video: 500 * 1024 * 1024,
};

type Signature = "jpeg" | "png" | "webp" | "mp3" | "wav" | "ogg" | "flac" | "ebml" | "isobmff";

/** Which declared MIME types each byte signature may legitimately carry. */
const SIGNATURE_TYPES: Record<Signature, readonly string[]> = {
  jpeg: ["image/jpeg"],
  png: ["image/png"],
  webp: ["image/webp"],
  mp3: ["audio/mpeg", "audio/mp3"],
  wav: ["audio/wav", "audio/x-wav", "audio/wave"],
  ogg: ["audio/ogg"],
  flac: ["audio/flac", "audio/x-flac"],
  ebml: ["audio/webm", "video/webm"],
  isobmff: ["audio/mp4", "audio/x-m4a", "video/mp4", "video/quicktime"],
};

export interface ValidatedUpload {
  kind: UploadKind;
  mimeType: string;
}

/**
 * Checks an upload by its declared type and its first bytes, so a renamed
 * executable or an SVG labelled as PNG is rejected before any processing.
 */
export async function validateUpload(
  file: Blob,
  maxBytes: Partial<Record<UploadKind, number>> = {},
): Promise<ValidatedUpload> {
  if (file.size === 0) throw new CaptureError("empty-file");

  const declared = normaliseType(file.type);
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  // iPhone cameras save HEIC by default. Its container looks like MP4, so catch it
  // before the video checks would misread it.
  if (HEIF_TYPES.includes(declared) || HEIF_BRANDS.has(isoBrand(head))) {
    throw new CaptureError(
      "unsupported-format",
      "HEIC/HEIF photos aren't supported. Convert the photo to JPEG or PNG before sending it.",
    );
  }
  if (declared && !kindOf(declared)) {
    throw new CaptureError("unsupported-format", `Files of type "${declared}" aren't supported.`);
  }

  const signature = sniff(head);
  if (!signature) {
    throw new CaptureError("unsupported-format", "The file's contents aren't a supported image, audio or video format.");
  }
  if (declared && !SIGNATURE_TYPES[signature].includes(declared)) {
    throw new CaptureError("unsupported-format", `The file's contents don't match its type "${declared}".`);
  }

  const mimeType = declared || (await inferType(file, signature));
  const kind = kindOf(mimeType)!;
  const limit = maxBytes[kind] ?? DEFAULT_MAX_UPLOAD_BYTES[kind];
  if (file.size > limit) {
    throw new CaptureError("file-too-large", `The file is larger than ${Math.round(limit / 1024 / 1024)} MB.`);
  }
  return { kind, mimeType };
}

function normaliseType(type: string): string {
  const base = type.split(";")[0]!.trim().toLowerCase();
  // Browsers fall back to octet-stream for unknown extensions; judge by contents instead.
  return base === "application/octet-stream" ? "" : base;
}

function kindOf(mimeType: string): UploadKind | undefined {
  return (Object.keys(ALLOWED) as UploadKind[]).find((kind) => ALLOWED[kind].includes(mimeType));
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

const HEIF_TYPES = ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "image/avif"];
const HEIF_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs", "mif1", "msf1", "avif", "avis"]);

/** The major brand of an ISO-BMFF file ("ftyp" box first), or "". */
function isoBrand(b: Uint8Array): string {
  return b.length >= 12 && ascii(b, 4, 8) === "ftyp" ? ascii(b, 8, 12) : "";
}

function sniff(b: Uint8Array): Signature | null {
  if (b.length < 4) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && ascii(b, 1, 4) === "PNG") return "png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "webp";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE") return "wav";
  if (ascii(b, 0, 3) === "ID3") return "mp3";
  // MPEG audio frame sync with a non-zero layer (layer 00 is AAC/ADTS).
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x06) !== 0) return "mp3";
  if (ascii(b, 0, 4) === "OggS") return "ogg";
  if (ascii(b, 0, 4) === "fLaC") return "flac";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "ebml";
  if (["ftyp", "moov", "mdat", "wide", "free"].includes(ascii(b, 4, 8))) return "isobmff";
  return null;
}

/** For files with no declared type (some OSes leave it empty). */
async function inferType(file: Blob, signature: Signature): Promise<string> {
  if (signature === "isobmff") {
    const brand = ascii(new Uint8Array(await file.slice(8, 12).arrayBuffer()), 0, 4);
    if (brand === "M4A " || brand === "M4B ") return "audio/mp4";
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  // WebM could be audio-only; treating it as video also runs speech-to-text on it.
  return SIGNATURE_TYPES[signature][signature === "ebml" ? 1 : 0]!;
}
