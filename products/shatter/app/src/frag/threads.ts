// S16: which Frag thread a view belongs to, and which demo app (Builds row) a web view shows.
// Frag T9 keys a thread by the document shown, but packages/frag has no Host API for it yet (ISSUES.md), so Shatter picks
// the thread: a web view is its S14 app key (every page of Hoard is one thread, whatever the session); a VNC view, no view,
// or a url that is not http(s) keeps today's key, the session id.
// S2: a Collide tab's thread is its file's, `collide:<file name>` (collideThreadKey); like an app thread it outlives a session.
import { appKey } from "../shell/frames";
import { collideThreadKey } from "../collide/files";

export function threadKeyOf(view: { kind: "web" | "vnc" | "collide"; url: string } | null, sessionId: string): string {
  if (view?.kind === "web") return appKey(view.url) ?? sessionId;
  if (view?.kind === "collide") return collideThreadKey(view.url);
  return sessionId;
}

/** A thread key that is an app (web) thread or a Collide file's thread, not a session: such threads outlive the session they were opened in (A). */
export const isAppThreadKey = (key: string): boolean => /^https?:\/\//i.test(key) || key.startsWith("collide:");

/** The Builds row's name for an http(s) URL on host exactly `localhost` with an explicit port that a row has; else null. */
export function demoAppName(url: string, rows: readonly { name: string; port: number }[]): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.hostname !== "localhost" || !u.port) return null;
  const port = Number(u.port);
  return rows.find((r) => r.port === port)?.name ?? null;
}
