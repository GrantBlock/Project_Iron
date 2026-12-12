// T9: retention of Local captures (START.md D6, ticket T9 item 2). Local shots older than Settings `retentionDays` (default 7) are
// deleted from `<user data>/Local/captures/` unless a thread pinned them; on start and every 24 hours (electron/main.cjs).
// Shared shots are not touched (they never leave this PC's captures folder, and the host keeps only names).
// Nothing here imports Node or Electron: `fs` and `path` are passed in, so the tests run with a fake folder.

export const DAY_MS = 86_400_000;
export const DEFAULT_RETENTION_DAYS = 7;

/** Days to keep shots: a whole number 1-365 (a number or its digits), or null. */
export function validRetentionDays(v: unknown): number | null {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
}

/** The part of `node:fs` pruning needs (lstat, never stat: a symlink is never followed). */
export interface RetentionFs {
  readdirSync(dir: string): string[];
  lstatSync(p: string): { isFile(): boolean; isSymbolicLink(): boolean; isDirectory(): boolean; mtimeMs: number };
  unlinkSync(p: string): void;
}

export interface PruneOptions {
  fs: RetentionFs;
  path: { join(...parts: string[]): string; resolve(...parts: string[]): string };
  capturesDir: string;
  now: () => Date;
  /** Must be a number 1-365; anything else deletes nothing (never delete on doubt, A). */
  retentionDays: unknown;
  pinnedPaths: Iterable<unknown>;
  /** Review round 1: "win32" compares the resolved paths case-blind (C:\ and c:\, Users and users). Default: case-sensitive. */
  platform?: string;
}

/**
 * Deletes the direct entries of capturesDir that are regular .png files (lstat), older than retentionDays (strictly more), and not
 * pinned. Returns the full paths deleted, in readdir order. Never throws, never recurses, never touches anything outside capturesDir.
 */
export function pruneCaptures(o: PruneOptions): string[] {
  const days = o.retentionDays;
  if (typeof days !== "number" || validRetentionDays(days) === null) return [];
  const key = (p: string) => (o.platform === "win32" ? o.path.resolve(p).toLowerCase() : o.path.resolve(p));
  const pinned = new Set<string>();
  try {
    for (const p of o.pinnedPaths) if (typeof p === "string" && p) pinned.add(key(p));
  } catch {
    return []; // the pinned list could not be read: delete nothing
  }
  let names: string[];
  try {
    names = o.fs.readdirSync(o.capturesDir);
  } catch {
    return [];
  }
  const now = o.now().getTime();
  if (!Number.isFinite(now)) return [];
  const limit = days * DAY_MS;
  const deleted: string[] = [];
  for (const name of names) {
    if (typeof name !== "string" || !/\.png$/i.test(name) || name.includes("/") || name.includes("\\")) continue;
    const full = o.path.join(o.capturesDir, name);
    try {
      const st = o.fs.lstatSync(full);
      if (!st.isFile() || st.isSymbolicLink() || st.isDirectory()) continue;
      if (!(now - st.mtimeMs > limit)) continue;
      if (pinned.has(key(full))) continue;
      o.fs.unlinkSync(full);
      deleted.push(full);
    } catch {
      /* this file only is skipped */
    }
  }
  return deleted;
}

export interface RetentionTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

/** Runs `run` at once (on start), then every 24 hours until stop(); a run that throws does not stop the schedule. */
export function scheduleRetention(run: () => void, timers: RetentionTimers = { setInterval: (f, ms) => globalThis.setInterval(f, ms), clearInterval: (id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>) }): { stop(): void } {
  const safe = () => {
    try {
      run();
    } catch {
      /* the next day tries again */
    }
  };
  safe();
  const id = timers.setInterval(safe, DAY_MS);
  return { stop: () => timers.clearInterval(id) };
}
