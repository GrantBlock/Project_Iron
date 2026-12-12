// The session (Grant 2026-12-11): every shot and photo since the last New session, and the one shown in the viewing
// area. Shots come from Take shot (or the Frag circle); photos are added for context. Pure functions, unit-tested.
// Shots are saved as files in Local/captures; T6 saves each session as a thread (src/native/threads.ts) and restores the
// open ones on start (restoreSessions).
import type { Message } from "../chat/chat";
import type { Thread } from "../native/threads";

/** T7: "file" (Open file: an image, a PDF or a Markdown file) and "page" (Open web page) join shots and photos. */
export type ItemKind = "shot" | "photo" | "file" | "page";

/** T7: what an opened file is. */
export type DocType = "image" | "pdf" | "markdown";

export interface SessionItem {
  id: string;
  kind: ItemKind;
  /** "Shot 2 · 10:23:03 AM" or "Photo · name.png": the tab title and the strip label. */
  name: string;
  /** The image as a data: URL ("" for a PDF, a Markdown file or a page until its capture arrives). */
  dataUrl: string;
  /** Where a shot, or the capture of an opened file or page (T7), was saved on this PC (Local/captures); photos have none. */
  path?: string;
  /** ISO time. */
  takenAt: string;
  /** T7, kind "file": the file's own name and type; a PDF's address in the page (blob: or data:), a Markdown file's text. */
  fileName?: string;
  doc?: DocType;
  src?: string;
  text?: string;
  /** T7, kind "page": the http(s) address. */
  url?: string;
  /** T9, kind "file": the file's size in bytes (part of its documentRef). */
  size?: number;
  /** T9, kind "shot": kept from retention. */
  pinned?: boolean;
  /** T9, kind "shot": its file was removed by retention (a placeholder is shown; the thread keeps it). */
  missing?: boolean;
}

export interface Session {
  items: SessionItem[];
  /** Id of the item in the viewing area, or null when the session is empty. */
  current: string | null;
}

export const emptySession: Session = { items: [], current: null };

let seq = 0;
export const newId = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;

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

/** T7: an opened file goes to the end and is shown: "File · name". */
export function addFile(s: Session, file: { id?: string; fileName: string; doc: DocType; dataUrl?: string; src?: string; text?: string; takenAt: string; size?: number }): Session {
  const item: SessionItem = {
    id: file.id ?? newId(),
    kind: "file",
    name: `File · ${file.fileName}`,
    fileName: file.fileName,
    doc: file.doc,
    dataUrl: file.dataUrl ?? "",
    takenAt: file.takenAt,
    ...(file.src !== undefined ? { src: file.src } : {}),
    ...(file.text !== undefined ? { text: file.text } : {}),
    ...(typeof file.size === "number" ? { size: file.size } : {}),
  };
  return { items: [...s.items, item], current: item.id };
}

/** T7: an opened web page (http or https only, see pageAddress) goes to the end and is shown: "Page · host". */
export function addPage(s: Session, page: { id?: string; url: string; takenAt: string }): Session {
  const host = new URL(page.url).hostname;
  const item: SessionItem = { id: page.id ?? newId(), kind: "page", name: `Page · ${host}`, dataUrl: "", url: page.url, takenAt: page.takenAt };
  return { items: [...s.items, item], current: item.id };
}

/** T7: the address typed in Open web page, when it is an http: or https: URL; anything else is null. */
export function pageAddress(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

/** T7: what Open file takes, by type or name: an image, a PDF or a Markdown file; anything else is null. */
export function docTypeOf(file: { name: string; type: string }): DocType | null {
  const name = file.name.toLowerCase();
  if (file.type.startsWith("image/")) return "image";
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (file.type === "text/markdown" || name.endsWith(".md") || name.endsWith(".markdown")) return "markdown";
  return null;
}

/** T7: an item's capture (path in Local/captures, and its picture when the item had none), in whichever session holds it. */
export function setCapture(s: Sessions, itemId: string, capture: { path: string; dataUrl?: string }): Sessions {
  return {
    ...s,
    tabs: s.tabs.map((t) =>
      t.session.items.some((i) => i.id === itemId)
        ? { ...t, session: { ...t.session, items: t.session.items.map((i) => (i.id === itemId ? { ...i, path: capture.path, ...(!i.dataUrl && capture.dataUrl ? { dataUrl: capture.dataUrl } : {}) } : i)) } }
        : t,
    ),
  };
}

/** T9 (A): the document an item is: "file:<file name>:<size in bytes>" for an opened file, "page:<href>" for a web page;
 *  shots and photos are none. Same name and size, or the same address, is the same document. */
export function documentRefOf(item: Pick<SessionItem, "kind" | "fileName" | "size" | "url"> | null | undefined): string | null {
  if (!item) return null;
  if (item.kind === "file" && item.fileName && typeof item.size === "number") return `file:${item.fileName}:${item.size}`.slice(0, 1024);
  if (item.kind === "page" && item.url) return `page:${item.url}`.slice(0, 1024);
  return null;
}

/** T9: Pin / unpin a shot of the session (a pinned shot's file is never removed by retention). */
export function togglePin(s: Session, id: string): Session {
  return { ...s, items: s.items.map((i) => (i.id === id && i.kind === "shot" ? { ...i, pinned: !i.pinned } : i)) };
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
  /** T7: a Shared thread's owner PC and last change (from its thread.json or the host), for the badge (improvement 9). */
  ownerPc?: string;
  updatedAt?: string;
  /** T7 review round 1: the id of this session's Shared copy on the host, unique across PCs (newSharedId at the first Share). */
  sharedId?: string;
  /** T9: the document this session's thread belongs to (documentRefOf), set by the first question asked while one is shown. */
  documentRef?: string;
}

/** Six random characters of a-z 0-9 (crypto when the page has it). */
export function randomSuffix(n = 6): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(n);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") crypto.getRandomValues(bytes);
  else for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}

/** A Shared id: "shared-<time36><random6>", so two PCs' "Session 1" never meet in one host thread. */
export const newSharedId = () => `shared-${Date.now().toString(36)}${randomSuffix(6)}`;

/** T7 review round 1: the id a session has on the host (its Shared id, else its own). */
export const hostIdOf = (t: Pick<SessionTab, "id" | "sharedId">) => t.sharedId ?? t.id;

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
    // T9: a shot whose file retention removed stays, as a placeholder (missing), so the thread keeps it.
    const items: SessionItem[] = (textOnly ? t.localShots! : (t.shots ?? []))
      .filter((s) => s.dataUrl || s.missing)
      .map((s) => ({ id: s.id, kind: "shot", name: s.name, dataUrl: s.dataUrl ?? "", path: s.path, takenAt: s.takenAt, ...(s.pinned ? { pinned: true } : {}), ...(s.missing ? { missing: true } : {}) }));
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
      ...(shared && t.ownerPc ? { ownerPc: t.ownerPc } : {}),
      ...(shared && t.updatedAt ? { updatedAt: t.updatedAt } : {}),
      ...(t.sharedId ? { sharedId: t.sharedId } : {}),
      ...(typeof t.documentRef === "string" && t.documentRef ? { documentRef: t.documentRef } : {}),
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

/** T7: the Shared threads from the host (sync.list()): one with a new id becomes a Shared tab at the end (not in front);
 *  one with a known id is that tab, whose owner PC and last change follow the host's. Returns the same object when nothing changed. */
export function mergeSynced(cur: Sessions, threads: readonly Thread[], dismissed: ReadonlySet<string> = new Set()): Sessions {
  // A thread closed on this PC never comes back (review round 1, item 2).
  const r = restoreSessions(threads.filter((t) => t && t.scope === "shared" && !dismissed.has(t.id)));
  if (!r) return cur;
  let changed = false;
  const byId = new Map(r.tabs.map((t) => [t.id, t]));
  // A tab is the host's thread when its own id or its Shared id is the thread's id.
  const known = (id: string) => cur.tabs.some((x) => x.id === id || x.sharedId === id);
  const tabs = cur.tabs.map((t) => {
    const s = byId.get(hostIdOf(t)) ?? byId.get(t.id);
    if (!s || t.scope !== "shared" || (s.ownerPc === t.ownerPc && s.updatedAt === t.updatedAt)) return t;
    changed = true;
    return { ...t, ownerPc: s.ownerPc ?? t.ownerPc, updatedAt: s.updatedAt ?? t.updatedAt };
  });
  const fresh = r.tabs.filter((t) => !known(t.id));
  if (!fresh.length && !changed) return cur;
  return { ...cur, tabs: [...tabs, ...fresh.map((t) => ({ ...t, key: `${t.id}:synced` }))], last: Math.max(cur.last, r.last) };
}

/**
 * T9 (D7, A): open a file or page (`add` puts it into a session and shows it). When another open tab's thread belongs to the same
 * document, that tab comes to the front with the document added. The session in front is adopted into it (and its tab removed,
 * its unsaved files, pages and photos carried over) when it has no message and no shot, so the thread appears once; otherwise
 * it stays as it is. Closed threads are never tabs, so they are never adopted. No match: the document goes into the session in front.
 */
export function openDocument(s: Sessions, ref: string | null, add: (x: Session) => Session): Sessions {
  const front = activeSession(s);
  // Review round 1: only this PC's Local threads; never a Shared tab (nor one synced from another PC).
  const owner = ref ? s.tabs.find((t) => t.documentRef === ref && t.scope !== "shared" && !t.key.endsWith(":synced")) : undefined;
  if (!owner || owner.id === front.id) return updateActive(s, add);
  const adopt = front.messages.length === 0 && !front.session.items.some((i) => i.kind === "shot");
  const carried = adopt ? front.session.items : [];
  const tabs = s.tabs
    .filter((t) => !adopt || t.id !== front.id)
    .map((t) => (t.id === owner.id ? { ...t, session: add({ ...t.session, items: [...t.session.items, ...carried] }) } : t));
  return { ...s, tabs, active: owner.id };
}

/** T9 review round 1: retention removed these capture files while Frag runs. A shot among them becomes a placeholder
 *  (missing, no picture); an opened file or page loses its capture path (its questions go without a picture). */
export function markRemoved(s: Sessions, paths: readonly string[]): Sessions {
  const gone = new Set(paths.filter((p) => typeof p === "string" && p));
  if (!gone.size) return s;
  let changed = false;
  const tabs = s.tabs.map((t) => {
    if (!t.session.items.some((i) => i.path && gone.has(i.path))) return t;
    changed = true;
    const items = t.session.items.map((i): SessionItem => {
      if (!i.path || !gone.has(i.path)) return i;
      if (i.kind === "shot") return { ...i, dataUrl: "", missing: true };
      const { path: _p, ...rest } = i;
      void _p;
      return rest;
    });
    return { ...t, session: { ...t.session, items } };
  });
  return changed ? { ...s, tabs } : s;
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
