import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { PreparedImage } from "./api";

export const MAX_EDGE = 2048;

/**
 * Re-encodes the image as JPEG before upload. That converts iPhone HEIC photos,
 * drops EXIF metadata (including GPS location), and caps the long edge at 2048 px.
 */
export async function prepareImage(uri: string): Promise<PreparedImage> {
  let ref = await ImageManipulator.manipulate(uri).renderAsync();
  const longEdge = Math.max(ref.width, ref.height);
  if (longEdge > MAX_EDGE) {
    const size = ref.width >= ref.height ? { width: MAX_EDGE } : { height: MAX_EDGE };
    ref = await ImageManipulator.manipulate(ref).resize(size).renderAsync();
  }
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  return { uri: saved.uri, mimeType: "image/jpeg" };
}
