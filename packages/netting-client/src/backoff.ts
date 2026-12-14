// SPDX-License-Identifier: Apache-2.0
// Exponential backoff with "equal jitter" (A, as Hoard's draft; SPEC 3.1: 1 s up to 60 s).
// ceil = min(60 s, 1 s * 2^attempt); delay = ceil * (0.5 + 0.5 * random()). attempt starts at 0.

export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 60_000;

export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const a = Number.isFinite(attempt) && attempt > 0 ? Math.min(attempt, 30) : 0;
  const ceil = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** a);
  const r = Math.min(1, Math.max(0, Number(random()) || 0));
  return ceil * (0.5 + 0.5 * r);
}

/** Wait `ms` with the setTimeout of the moment (so fake timers apply); resolves early when `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      globalThis.clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const t = globalThis.setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}
