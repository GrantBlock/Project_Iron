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
