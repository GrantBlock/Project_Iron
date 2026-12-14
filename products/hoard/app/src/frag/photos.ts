// The one path every Frag photo takes before upload (H6): H5's in-house stripper (jolt/exif.ts) removes the location
// from JPEG, PNG and WebP; HEIC is sent as it is (A, ISSUES 19) and the composer says so; anything else is refused
// (ExifError) and not attached.
import type { UploadInput } from "@hoard/netting-client";
import { ExifError, stripLocation } from "../jolt/exif";
import { uploadName } from "../jolt/store";

export type PreparedPhoto = {
  input: UploadInput;
  /** true when the location was removed (JPEG, PNG, WebP); false for HEIC (sent as is). */
  removed: boolean;
  /** What the composer shows under the photo. */
  note: "Location removed" | "Location not removed (HEIC)";
};

const MIME = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic" } as const;

/** A picked photo, ready for the H2 uploads, with its location removed. Throws ExifError when it cannot be sent. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const r = stripLocation(new Uint8Array(await file.arrayBuffer()));
  const input = { name: uploadName(file.name || "photo.jpg"), mime: MIME[r.kind], data: r.bytes };
  if (r.kind === "heic") {
    console.info("Hoard: a HEIC photo was attached as is (location not removed; Run 1 assumption).");
    return { input, removed: false, note: "Location not removed (HEIC)" };
  }
  return { input, removed: true, note: "Location removed" };
}

/** The message shown when a picked file cannot be attached. */
export const photoError = (e: unknown) => (e instanceof ExifError ? `${e.message} Not attached.` : "This photo could not be read. Not attached.");
