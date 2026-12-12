// The session (Grant 2026-12-11): every shot and photo since the last New session, and the one shown in the viewing
// area. Shots come from Take shot (or the Frag circle); photos are added for context. Pure functions, unit-tested.
// Shots are saved as files in Local/captures; T6 saves each session as a thread (src/native/threads.ts) and restores the
// open ones on start (restoreSessions).
import type { Message } from "../chat/chat";
import type { Thread } from "../native/threads";

export type ItemKind = "shot" | "photo";

export interface SessionItem {
  id: string;
  kind: ItemKind;
  /** "Shot 2 · 10:23:03 AM" or "Photo · name.png": the tab title and the strip label. */
  name: string;
  /** The image as a data: URL. */
  dataUrl: string;
  /** Where a shot was saved on this PC (Local); photos have none. */
  path?: string;
  /** ISO time. */
  takenAt: string;
}

export interface Session {
  items: SessionItem[];
  /** Id of the item in the viewing area, or null when the session is empty. */
  current: string | null;
}

export const emptySession: Session = { items: [], current: null };

let seq = 0;
const newId = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;

export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** A new shot goes to the end and is shown. */
export function addShot(s: Session, shot: { dataUrl: string; path?: string; takenAt: string }): Session {
  const n = s.items.filter((i) => i.kind === "shot").length + 1;
  const item: SessionItem = { id: newId(), kind: "shot", name: `Shot ${n} · ${timeLabel(shot.takenAt)}`, ...shot };
  return { items: [...s.items, item], current: item.id };
}

/** A photo added for context goes to the end and is shown. */
export function addPhoto(s: Session, photo: { dataUrl: string; fileName: string; takenAt: string }): Session {
  const item: SessionItem = { id: newId(), kind: "photo", name: `Photo · ${photo.fileName}`, dataUrl: photo.dataUrl, takenAt: photo.takenAt };
  return { items: [...s.items, item], current: item.id };
}

/** Show another item of the session. */
export function select(s: Session, id: string): Session {
  return s.current === id || !s.items.some((i) => i.id === id) ? s : { ...s, current: id };
}

export const currentItem = (s: Session): SessionItem | null => s.items.find((i) => i.id === s.current) ?? null;

/** The header tabs are sessions (Grant 2026-12-11): "Session 1", "Session 2", …; each keeps its shots and its chat. */
export interface SessionTab {
  id: string;
  /** T6: React key of its chat (stays when a live session is renumbered; restored threads get their own). */
  key: string;
  /** Its number: "Session n". */
  n: number;
  session: Session;
  /** T6: Local (default) or Shared; `includeShots` is the answer to "Include shots?" when Shared. */
  scope: "local" | "shared";
  includeShots: boolean;
  /** T6: the chat's latest messages (ChatPanel onMessages), for the thread. */
  messages: Message[];
  /** T6: a restored thread's messages, read by its ChatPanel at mount. */
  initial?: Message[];
  /** T6: a restored thread's title, when it is not "Session n". */
  title?: string;
}

export interface Sessions {
  tabs: SessionTab[];
  active: string;
  /** The last number used. */
  last: number;
}

const tabOf = (n: number): SessionTab => ({ id: `session-${n}`, key: `session-${n}`, n, session: emptySession, scope: "local", includeShots: false, messages: [] });

/** Frag opens with one empty session. */
export const firstSessions = (): Sessions => ({ tabs: [tabOf(1)], active: "session-1", last: 1 });

export const sessionTitle = (t: SessionTab) => t.title ?? `Session ${t.n}`;

/** True when nothing happened in the session yet (no item, no message). */
export const isEmptySession = (t: SessionTab) => t.session.items.length === 0 && t.messages.length === 0;

/** T6: the saved threads as sessions (oldest first); the last is in front (A) and + continues after the highest number (A). */
export function restoreSessions(threads: readonly Thread[]): Sessions | null {
  const tabs: SessionTab[] = [];
  let last = 0;
  for (const t of threads) {
    if (!t || typeof t.id !== "string" || tabs.some((x) => x.id === t.id)) continue;
    const m = /^Session (\d+)$/.exec(t.title ?? "") ?? /^session-(\d+)$/.exec(t.id);
    const n = m ? Number(m[1]) : 0;
    last = Math.max(last, n);
    // A Shared text-only thread keeps this PC's shots in localShots (and messages' localImagePath).
    const textOnly = t.scope === "shared" && Array.isArray(t.localShots);
    const items: SessionItem[] = (textOnly ? t.localShots! : (t.shots ?? [])).filter((s) => s.dataUrl).map((s) => ({ id: s.id, kind: "shot", name: s.name, dataUrl: s.dataUrl!, path: s.path, takenAt: s.takenAt }));
    const current = items.some((i) => i.id === t.current) ? t.current : (items[items.length - 1]?.id ?? null);
    const messages = (t.messages ?? []).map(({ localImagePath, ...m }) => (localImagePath && !m.imagePath ? { ...m, imagePath: localImagePath } : m)) as Message[];
    const shared = t.scope === "shared";
    tabs.push({
      id: t.id,
      key: `${t.id}:restored`,
      n,
      session: { items, current },
      scope: shared ? "shared" : "local",
      includeShots: shared && !textOnly && (items.length > 0 || messages.some((x) => x.imagePath)),
      messages,
      initial: messages,
      ...(m && t.title === `Session ${n}` ? {} : { title: t.title || t.id }),
    });
  }
  if (!tabs.length) return null;
  return { tabs, active: tabs[tabs.length - 1].id, last };
}

/** T6: the restored threads joined with sessions already open (the list answered late). A live session whose id a
 *  restored thread has gets a fresh number after the highest one, so no thread is dropped or overwritten. */
export function mergeRestored(cur: Sessions, restored: Sessions): Sessions {
  if (cur.tabs.every(isEmptySession)) return restored;
  let last = Math.max(cur.last, restored.last);
  const taken = new Set(restored.tabs.map((t) => t.id));
  let active = cur.active;
  const live = cur.tabs
    .filter((t) => !isEmptySession(t) || !taken.has(t.id))
    .map((t) => {
      if (!taken.has(t.id)) return t;
      let n = ++last;
      while (taken.has(`session-${n}`)) n = ++last;
      const id = `session-${n}`;
      if (active === t.id) active = id;
      return { ...t, id, n, title: undefined };
    });
  if (!live.some((t) => t.id === active)) active = live[live.length - 1]?.id ?? restored.active;
  return { tabs: [...restored.tabs, ...live], active, last };
}

/** Change one session by id. */
export function updateTab(s: Sessions, id: string, f: (t: SessionTab) => SessionTab): Sessions {
  return { ...s, tabs: s.tabs.map((t) => (t.id === id ? f(t) : t)) };
}

/** + in the tab bar: a new empty session, in front. */
export function newSession(s: Sessions): Sessions {
  const t = tabOf(s.last + 1);
  return { tabs: [...s.tabs, t], active: t.id, last: t.n };
}

/** Close a session (its shots and chat go). The next one takes its place; closing the last leaves a new empty one. */
export function closeSession(s: Sessions, id: string): Sessions {
  const i = s.tabs.findIndex((t) => t.id === id);
  if (i < 0) return s;
  const tabs = s.tabs.filter((t) => t.id !== id);
  if (!tabs.length) return newSession({ ...s, tabs: [] });
  return { ...s, tabs, active: s.active === id ? tabs[Math.min(i, tabs.length - 1)].id : s.active };
}

export function activateSession(s: Sessions, id: string): Sessions {
  return s.active === id || !s.tabs.some((t) => t.id === id) ? s : { ...s, active: id };
}

export const activeSession = (s: Sessions): SessionTab => s.tabs.find((t) => t.id === s.active) ?? s.tabs[0];

/** Change the session in front (add a shot, select an item, …). */
export function updateActive(s: Sessions, f: (x: Session) => Session): Sessions {
  return { ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, session: f(t.session) } : t)) };
}
