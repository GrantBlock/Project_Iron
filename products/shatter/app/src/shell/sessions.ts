// T2: where the window's sessions come from.
//   - desktop app: window.shatter.sessions (the main process: the save location on the Shatter host, or the host
//     over HTTP on a Connected PC), with its change events;
//   - browser build: localStorage "shatter.sessions" (A), so a reload or another tab lists them again;
//   - ?sample in the URL: sample sessions in memory only, tagged and marked "sample", never saved.
import { strToU8, zipSync } from "fflate";
import { buildSession, check, patchSession, SessionSchema, slugify, uniqueSlug, type NewSession, type Session, type SessionEvent, type SessionPatch } from "../native/session";
import type { RuntimeEvent, ShatterBridge } from "../native/bridge";
import { ShortcutsSchema, type Shortcut } from "../native/shortcut";

export interface SessionsBackend {
  readonly kind: "desktop" | "browser" | "sample";
  /** What can be shown before the first list() answers (the browser build reads localStorage at once). */
  initial(): Session[];
  list(): Promise<Session[]>;
  create(input: NewSession): Promise<Session>;
  update(id: string, patch: SessionPatch): Promise<Session>;
  remove(id: string): Promise<void>;
  /** Save the session as a zip: the desktop app asks where; the browser downloads it. A message for the toast. */
  exportZip(id: string): Promise<string | null>;
  /** Changes made elsewhere (another PC, another tab), or "resync" (list again); returns a function that stops listening. */
  subscribe(listener: (e: RuntimeEvent) => void): () => void;
  /** T7: the session's shortcuts in saved order (desktop: shortcuts.json on the host; browser: inside the session). */
  shortcuts(id: string): Promise<Shortcut[]>;
  /** T7: replace the session's shortcuts; the saved list, and the session when the backend changed it here. */
  saveShortcuts(id: string, list: Shortcut[]): Promise<{ list: Shortcut[]; session: Session | null }>;
}

/** T7: the shortcuts kept inside a browser session (A); a bad list reads as none. */
export function storedShortcuts(s: Pick<Session, "shortcuts">): Shortcut[] {
  const r = ShortcutsSchema.safeParse(s.shortcuts);
  return r.success ? r.data : [];
}

export const SESSIONS_KEY = "shatter.sessions";
export const SAMPLE_TAG = "sample";

type Store = Pick<Storage, "getItem" | "setItem">;
const local = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The sessions kept in the browser: each entry zod-checked; a bad one is dropped (A). */
export function readStored(raw: string | null): Session[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out: Session[] = [];
  for (const v of value) {
    const r = SessionSchema.safeParse(v);
    if (r.success && !out.some((s) => s.id === r.data.id)) out.push(r.data);
  }
  return out;
}

/** A zip like the host's Export (D19): <slug>/session.json, shortcuts.json, summaries/, clips/. */
export function zipOf(s: Session): Uint8Array {
  // Copied into this realm's Uint8Array: fflate tells files from folders with instanceof.
  const bytes = (text: string) => new Uint8Array(strToU8(text));
  return zipSync({
    [`${s.slug}/session.json`]: bytes(`${JSON.stringify(s, null, 2)}\n`),
    [`${s.slug}/shortcuts.json`]: bytes(`${JSON.stringify(storedShortcuts(s), null, 2)}\n`),
    [`${s.slug}/summaries/`]: new Uint8Array(0),
    [`${s.slug}/clips/`]: new Uint8Array(0),
  });
}

function download(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Sessions in memory, optionally saved through `persist` after every change. */
export function memoryBackend(kind: "browser" | "sample", load: () => Session[], persist: (all: Session[]) => void, now: () => number = Date.now): SessionsBackend {
  let all = load();
  const listeners = new Set<(e: SessionEvent) => void>();
  const find = (id: string) => {
    const s = all.find((x) => x.id === id);
    if (!s) throw new Error("That session is not there any more.");
    return s;
  };
  const save = () => persist(all);
  return {
    kind,
    initial: () => [...all],
    async list() {
      all = kind === "browser" ? load() : all;
      return [...all];
    },
    async create(input) {
      all = kind === "browser" ? load() : all;
      const draft = buildSession(input, "session", now());
      const slug = uniqueSlug(slugify(draft.name), (x) => all.some((s) => s.slug === x));
      const s = { ...draft, slug, shatterFile: `${slug}/session.json` };
      all = [...all, s];
      save();
      return s;
    },
    async update(id, patch) {
      all = kind === "browser" ? load() : all;
      const s = patchSession(find(id), patch, now());
      all = all.map((x) => (x.id === id ? s : x));
      save();
      return s;
    },
    async remove(id) {
      all = kind === "browser" ? load() : all;
      find(id);
      all = all.filter((x) => x.id !== id);
      save();
    },
    async shortcuts(id) {
      all = kind === "browser" ? load() : all;
      const s = all.find((x) => x.id === id);
      return s ? storedShortcuts(s) : [];
    },
    async saveShortcuts(id, list) {
      all = kind === "browser" ? load() : all;
      const checked = check(ShortcutsSchema, list, "The shortcuts");
      if (new Set(checked.map((x) => x.id)).size !== checked.length) throw new Error("Two shortcuts have the same id.");
      const was = find(id);
      const s = check(SessionSchema, { ...was, shortcuts: checked, lastActivity: new Date(Math.max(now(), Date.parse(was.lastActivity) + 1)).toISOString() }, "The session");
      all = all.map((x) => (x.id === id ? s : x));
      save();
      return { list: checked, session: s };
    },
    async exportZip(id) {
      const s = find(id);
      download(`${s.slug}.zip`, zipOf(s));
      return `${s.slug}.zip downloaded`;
    },
    subscribe(listener) {
      listeners.add(listener);
      // Another tab of the same browser changed the list: tell the window what changed.
      const onStorage = (ev: StorageEvent) => {
        if (kind !== "browser" || ev.key !== SESSIONS_KEY) return;
        const before = all;
        all = load();
        for (const s of all) {
          const was = before.find((b) => b.id === s.id);
          if (!was) listener({ type: "session-created", session: s });
          else if (JSON.stringify(was) !== JSON.stringify(s)) listener({ type: "session-changed", session: s });
        }
        for (const b of before) if (!all.some((s) => s.id === b.id)) listener({ type: "session-removed", id: b.id });
      };
      if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
  };
}

/** The sample sessions of `?sample` (never saved). */
export function sampleSessions(now: number = Date.now()): Session[] {
  const make = (name: string, slug: string, ago: number, extra: Partial<Session> = {}): Session => ({
    ...buildSession({ name, tags: [SAMPLE_TAG] }, slug, now - ago, `sample-${slug}`),
    ...extra,
  });
  return [
    make("Line 3 HMI retrofit", "line-3-hmi-retrofit", 5 * 60_000, { state: "usable", pinned: true }),
    make("Packaging cell layout", "packaging-cell-layout", 2 * 3_600_000),
    make("Old conveyor quote", "old-conveyor-quote", 9 * 86_400_000, { state: "archived" }),
  ].map((s) => check(SessionSchema, s, "A sample session"));
}

export function browserBackend(store: Store | null = local()): SessionsBackend {
  return memoryBackend(
    "browser",
    () => {
      try {
        return readStored(store?.getItem(SESSIONS_KEY) ?? null);
      } catch {
        return [];
      }
    },
    (all) => {
      try {
        store?.setItem(SESSIONS_KEY, JSON.stringify(all));
      } catch {
        /* storage full or blocked: the sessions still work until the tab closes */
      }
    },
  );
}

export function desktopBackend(b: ShatterBridge["sessions"], sc?: ShatterBridge["shortcuts"]): SessionsBackend {
  return {
    kind: "desktop",
    initial: () => [],
    list: () => b.list(),
    create: (input) => b.create(input),
    update: (id, patch) => b.update(id, patch),
    remove: (id) => b.remove(id),
    async exportZip(id) {
      const file = await b.exportZip(id);
      return file ? `Exported to ${file}` : null;
    },
    subscribe: (listener) => b.onEvent(listener),
    shortcuts: async (id) => (sc ? sc.list(id) : []),
    async saveShortcuts(id, list) {
      if (!sc) throw new Error("This version of Shatter cannot save shortcuts. Restart Shatter.");
      return { list: await sc.save(id, list), session: null };
    },
  };
}

/** The backend for this window: ?sample → samples; window.shatter.sessions → the desktop app; else the browser. */
export function pickBackend(search: string, bridge: Partial<ShatterBridge> | undefined): SessionsBackend {
  if (new URLSearchParams(search).has("sample")) return memoryBackend("sample", () => sampleSessions(), () => undefined);
  if (bridge?.sessions) return desktopBackend(bridge.sessions, bridge.shortcuts);
  return browserBackend();
}

/** Apply one change event to a list (by id; a created one already there is replaced). */
export function applyEvent(list: readonly Session[], e: SessionEvent): Session[] {
  if (e.type === "session-removed") return list.filter((s) => s.id !== e.id);
  const i = list.findIndex((s) => s.id === e.session.id);
  if (i < 0) return [...list, e.session];
  // An older copy never replaces a newer one (events and replies can cross).
  if (Date.parse(list[i].lastActivity) > Date.parse(e.session.lastActivity)) return [...list];
  return list.map((s, j) => (j === i ? e.session : s));
}
