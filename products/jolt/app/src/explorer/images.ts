// SPDX-License-Identifier: AGPL-3.0-only
// T9b: the one rule for the images Add photos / Add snip take, shared by the page (archive.ts) and the main process (files.ts).

/** By extension (A); the page's input also says `accept="image/*"` and Electron's dialog has the same filter. */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "bmp"] as const;
/** At most this many bytes per added image (A). */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
/** At most this many images per Add photos (A, review r1). */
export const MAX_IMAGE_BATCH = 20;

export function isImageName(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot > 0 && (IMAGE_EXTENSIONS as readonly string[]).includes(name.slice(dot + 1).toLowerCase());
}

/** Why a batch is refused before anything is read (count, then size and type by name), or null. */
export function batchProblem(files: readonly { name: string; size: number }[], multiple: boolean): string | null {
  if (!multiple && files.length > 1) return "Add snip takes one image file.";
  if (files.length > MAX_IMAGE_BATCH) return `Jolt adds at most ${MAX_IMAGE_BATCH} images at a time; ${files.length} were picked. Nothing was added.`;
  const bad = files.find((f) => !isImageName(f.name) || f.size > MAX_IMAGE_BYTES);
  return bad ? `“${bad.name}” is not an image Jolt adds (PNG, JPEG, GIF, WebP or BMP, at most 50 MB). Nothing was added.` : null;
}
