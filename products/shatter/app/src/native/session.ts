// T2: the Session object (SPEC.md "Data model"), its zod schema and the pure helpers shared by the host's storage
// (src/native/host/storage.ts), the Connected PC client (src/native/client/) and the browser build
// (src/shell/sessions.ts). No Node or Electron imports: the renderer imports this file too.
import { z } from "zod";

export const SESSION_STATES = ["wip", "usable", "archived"] as const;
export type SessionState = (typeof SESSION_STATES)[number];

/** The longest session name kept (A). */
export const MAX_NAME = 200;
const name = z.string().trim().min(1, "the name is empty").max(MAX_NAME, `the name is longer than ${MAX_NAME} characters`);
const tags = z.array(z.string().trim().min(1).max(64)).max(64);
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString() === s, "not an ISO 8601 time");

/**
 * session.json (D19). nodes, connections and shortcuts are filled by later tasks (T3, T7–T9); T2 keeps them as
 * arrays of objects. shatterFile is the session's Shatter file relative to the save location (A: "<slug>/session.json").
 */
export const SessionSchema = z.object({
  id: z.string().min(1).max(128),
  name,
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "not a safe folder name").max(80),
  state: z.enum(SESSION_STATES),
  tags,
  pinned: z.boolean(),
  lastActivity: iso,
  nodes: z.array(z.record(z.string(), z.unknown())),
  connections: z.array(z.record(z.string(), z.unknown())),
  shortcuts: z.array(z.record(z.string(), z.unknown())),
  shatterFile: z.string(),
});
export type Session = z.infer<typeof SessionSchema>;

export const NewSessionSchema = z.object({ name, tags: tags.optional(), state: z.enum(SESSION_STATES).optional(), pinned: z.boolean().optional() });
export type NewSession = z.input<typeof NewSessionSchema>;

export const SessionPatchSchema = z.object({ name: name.optional(), state: z.enum(SESSION_STATES).optional(), pinned: z.boolean().optional(), tags: tags.optional() });
export type SessionPatch = z.input<typeof SessionPatchSchema>;

/** What the host pushes over /events (and the desktop app over IPC). */
export type SessionEvent = { type: "session-created" | "session-changed"; session: Session } | { type: "session-removed"; id: string };

/** A zod error as one readable line: "<where>: state: Invalid option ...; name: ...". */
export function zodMessage(where: string, error: z.ZodError): string {
  const parts = error.issues.map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`);
  return `${where} is not valid: ${parts.join("; ")}`;
}

/** Check a value with a schema; throws an Error naming `where` and each bad field. */
export function check<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(zodMessage(where, r.error));
  return r.data;
}

/** Lower case a-z 0-9 and "-", no leading/trailing "-"; nothing left → "session". */
export function slugify(input: string): string {
  const s = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s || "session";
}

/** A folder name a session may have: [a-z0-9-] only, never "", "." or "..". */
export function isSafeSlug(slug: string): boolean {
  return typeof slug === "string" && /^[a-z0-9-]+$/.test(slug) && slug.length <= 80;
}

/** `base`, or base-2, base-3, ... : the first one not in `taken`. */
export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  if (!taken(base)) return base;
  for (let n = 2; ; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
}

export const newId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

/** A new Session object from checked input (no files written). */
export function buildSession(input: unknown, slug: string, now: number, id: string = newId()): Session {
  const i = check(NewSessionSchema, input, "The new session");
  return check(
    SessionSchema,
    {
      id,
      name: i.name,
      slug,
      state: i.state ?? "wip",
      tags: i.tags ?? [],
      pinned: i.pinned ?? false,
      lastActivity: new Date(now).toISOString(),
      nodes: [],
      connections: [],
      shortcuts: [],
      shatterFile: `${slug}/session.json`,
    },
    "The new session",
  );
}

/** A session with a checked patch applied; id and slug never change; lastActivity = now. */
export function patchSession(s: Session, patch: unknown, now: number): Session {
  const p = check(SessionPatchSchema, patch ?? {}, "The session change");
  const next: Session = { ...s, lastActivity: new Date(Math.max(now, Date.parse(s.lastActivity) + 1)).toISOString() };
  if (p.name !== undefined) next.name = p.name;
  if (p.state !== undefined) next.state = p.state;
  if (p.pinned !== undefined) next.pinned = p.pinned;
  if (p.tags !== undefined) next.tags = p.tags;
  return check(SessionSchema, next, "The session");
}

/** Newest lastActivity first (the storage's order). */
export const byActivity = (a: Session, b: Session): number => Date.parse(b.lastActivity) - Date.parse(a.lastActivity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** The Sessions list's order: pinned first, then newest lastActivity first. */
export function sortForList<T extends Session>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || byActivity(a, b));
}

/** "Session 1", "Session 2", ...: the first one no session has (A). */
export function defaultName(existing: readonly { name: string }[]): string {
  const names = new Set(existing.map((s) => s.name.toLowerCase()));
  for (let n = existing.length + 1; ; n++) if (!names.has(`session ${n}`)) return `Session ${n}`;
}
