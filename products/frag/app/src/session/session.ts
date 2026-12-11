// The session (Grant 2026-12-11): every shot and photo since the last New session, and the one shown in the viewing
// area. Shots come from Take shot (or the Frag circle); photos are added for context. Pure functions, unit-tested.
// Kept in memory: closing Frag or New session starts over (A). Shots are also saved as files in Local/captures.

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
  /** Its number in this run of Frag: "Session n". */
  n: number;
  session: Session;
}

export interface Sessions {
  tabs: SessionTab[];
  active: string;
  /** The last number used. */
  last: number;
}

const tabOf = (n: number): SessionTab => ({ id: `session-${n}`, n, session: emptySession });

/** Frag opens with one empty session. */
export const firstSessions = (): Sessions => ({ tabs: [tabOf(1)], active: "session-1", last: 1 });

export const sessionTitle = (t: SessionTab) => `Session ${t.n}`;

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
