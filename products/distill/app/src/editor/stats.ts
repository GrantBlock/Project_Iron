// SPDX-License-Identifier: AGPL-3.0-only
// The status bar's word count and "Saved HH:MM" (T5).

/** Whitespace-separated tokens that hold a letter or a digit (A); Markdown marks alone are not words. */
export function wordCount(body: string): number {
  let n = 0;
  for (const t of body.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(t)) n++;
  return n;
}
export const formatWordCount = (n: number): string => `${n} ${n === 1 ? "word" : "words"}`;
const pad = (n: number) => String(n).padStart(2, "0");
/** "Saved 09:05": local time, 24 h. */
export const savedLabel = (d: Date): string => `Saved ${pad(d.getHours())}:${pad(d.getMinutes())}`;
