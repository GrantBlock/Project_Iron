/**
 * Key checks for hosts. Run these on the server only: the key itself never reaches the browser,
 * only the resulting demo flag does.
 */

/** True when `value` is missing, blank or still a `[placeholder]` from `.env.example`. */
export function isPlaceholderKey(value: string | undefined | null): boolean {
  const key = (value ?? "").trim();
  return key === "" || /^\[.*\]$/.test(key);
}
