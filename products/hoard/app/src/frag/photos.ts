// The one path every Frag photo takes before upload (H6). For now it passes the file's bytes through unchanged;
// once H5 (in-house EXIF/PNG/WebP location stripper) is on hoard/run, this calls it (SPEC: location removed).
import type { UploadInput } from "@hoard/netting-client";

/** A picked photo, ready for the H2 uploads: name, type and bytes (location stripping: H5, wired here later). */
export async function preparePhoto(file: File): Promise<UploadInput> {
  const data = new Uint8Array(await file.arrayBuffer());
  return { name: file.name || "photo", mime: file.type || "application/octet-stream", data };
}
