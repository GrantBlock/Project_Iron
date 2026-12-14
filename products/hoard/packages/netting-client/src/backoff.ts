// Exponential backoff with "equal jitter" (SPEC Connection model 2: 1 s -> 60 s cap).
// ceil = min(60 s, 1 s * 2^attempt); delay = ceil * (0.5 + 0.5 * random()). attempt starts at 0.

export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 60_000;

export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const a = Number.isFinite(attempt) && attempt > 0 ? Math.min(attempt, 30) : 0;
  const ceil = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** a);
  const r = Math.min(1, Math.max(0, Number(random()) || 0));
  return ceil * (0.5 + 0.5 * r);
}

export type Clock = { now(): number; sleep(ms: number): Promise<void> };

/** Date.now and setTimeout, looked up at call time so fake timers apply. */
export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms)),
};
