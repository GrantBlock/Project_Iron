// SPDX-License-Identifier: AGPL-3.0-only
// The desktop implementation of the platform interface (T1): calls the preload bridge window.distill
// (electron/preload.cjs). Replies are checked here before the app uses them.
import { z } from "zod";
import { settingsSchema } from "../settings/schema";
import type { LibraryRecord, LibraryView, Platform, PlatformInfo, StoreEntry, StoreWatchEvent, StoreWriteResult, TrashItem } from "./types";
import { conflictRequest, conflictResolution, resolveResult, syncSnapshot, type ConflictRequest, type ConflictResolution } from "../sync/types";
import { askInAppWindow } from "./jolt";
import { HANDOFF_APP, type HandoffApp } from "../model/apps";
import { fragSessionInfo, hostClip, hostFragSession, integrationStatus, isFlagged, joltPick, pickRequest } from "../integrations/schema";
import type { AiRunRequest, Clip, FragSession, IntegrationStatus } from "./types";
import { aiRunRequest } from "../ai/schema";

export interface DistillBridge {
  info(): Promise<PlatformInfo>;
  libraries(): Promise<unknown>;
  store: {
    list(library: string, folder: string): Promise<unknown>;
    read(library: string, path: string): Promise<unknown>;
    create(library: string, path: string, bytes: Uint8Array, opts?: { origin: "ai" }): Promise<unknown>;
    write(library: string, path: string, bytes: Uint8Array, opts: { baseRev: string; origin?: "ai" }): Promise<unknown>;
    rename(library: string, path: string, newName: string): Promise<unknown>;
    mkdir(library: string, path: string): Promise<unknown>;
    move(library: string, path: string, to: string): Promise<unknown>;
    delete(library: string, path: string): Promise<unknown>;
    restore(library: string, trashPath: string): Promise<unknown>;
    listTrash(library: string): Promise<unknown>;
    purge(library: string, trashPath: string): Promise<unknown>;
    transfer(fromLibrary: string, path: string, toLibrary: string, toPath: string): Promise<unknown>;
  };
  watch(library: string, cb: (e: unknown) => void, onError?: (message: string) => void): () => void;
  /** Electron's preload only (the browser e2e's fake bridge has none): the close/quit flush. */
  onFlush?(flush: () => Promise<boolean>): () => void;
  /** T8: Electron's preload and the T8 browser fake; absent on the other fake bridges. */
  sync?: {
    state(): Promise<unknown>;
    onChange?(cb: (s: unknown) => void): () => void;
    conflict?(library: string, path: string): Promise<unknown>;
    resolve?(library: string, path: string, r: ConflictResolution): Promise<unknown>;
  };
  /** T8: the real Jolt (through the Netting Agent, later) or a test's fake; absent => the in-app window. */
  jolt?: { resolveConflict(req: ConflictRequest): Promise<unknown> };
  /** T7: Electron's preload; absent on the browser tests' fake bridges (no cache: the index is built from the files). */
  searchCache?: { load(): Promise<unknown>; save(text: string): Promise<unknown> };
  /** T14: Electron's preload and the T14 browser fake; absent on the other fake bridges and the web build. */
  settings?: { load(): Promise<unknown>; save(input: { settings: unknown; claudeKey?: string | null }): Promise<unknown> };
  /** T14: Settings › Libraries (T3 API). */
  libraryAdmin?: {
    list(): Promise<unknown>;
    add(input: { name: string; root: string; scope: "local" | "shared" }): Promise<unknown>;
    remove(id: string): Promise<unknown>;
    rename(id: string, name: string): Promise<unknown>;
    pick(): Promise<unknown>;
  };
  /** T9: Electron's preload and the T9 browser fake; absent on the older fake bridges and the web build. */
  integrations?: {
    status(): Promise<unknown>;
    jolt: { pick(req: { types: string[] }): Promise<unknown>; reveal(req: { library: string; path: string }): Promise<unknown> };
    apps: { open(req: { app: HandoffApp; library: string; path: string }): Promise<unknown> };
    clips(limit: number): Promise<unknown>;
    frag: { sessions(): Promise<unknown>; session(id: string): Promise<unknown> };
  };
  /** T10: Electron's preload and the T10 browser fake; absent on the older fake bridges and the web build. */
  ai?: { status(): Promise<unknown>; run(req: AiRunRequest): Promise<unknown> };
  /** T12: Electron's preload and the T12 browser fake declare `{ version: 1 }`; nothing else is on it. */
  ink?: unknown;
  /** T16: `{ version: 1 }` where the page may record; `transcribe` where the host's transcription is reachable through the main process. */
  audio?: unknown;
  transcribe?: { status(): Promise<unknown>; start(req: { library: string; path: string }): Promise<unknown>; job(id: string): Promise<unknown> };
}

declare global {
  interface Window {
    distill?: DistillBridge;
  }
}

/**
 * T13: the platform over a bridge object: Electron's `window.distill` (the desktop) or the web build's in-page bridge
 * (src/web/bridge.ts). Every reply is checked the same way.
 */
export function createBridgePlatform(get: () => DistillBridge | undefined): Platform {
  const bridge = (): DistillBridge => {
    const b = get();
    if (!b) throw new Error("The Distill desktop shell is not available: start Distill from its app.");
    return b;
  };

  const libraryView = z.object({
    id: z.string(),
    name: z.string(),
    scope: z.enum(["local", "shared"]),
    isObsidianVault: z.boolean(),
    reachable: z.boolean(),
    status: z.enum(["local", "online", "offline", "no-host", "unauthorized"]),
    notes: z.array(z.string()),
  });
  const entry = z.object({ name: z.string(), path: z.string(), kind: z.enum(["file", "dir"]), rev: z.string().optional(), unsupported: z.literal(true).optional() });
  const trashed = z.object({ trashPath: z.string() });
  const trashItem = z.object({ trashPath: z.string(), originalPath: z.string(), deletedAt: z.string() });
  const bytes = z.instanceof(Uint8Array);
  const read = z.object({ bytes, rev: z.string() });
  const created = z.object({ rev: z.string() });
  const written = z.union([z.object({ ok: z.literal(true), rev: z.string() }), z.object({ ok: z.literal(false), conflict: z.literal(true), serverRev: z.string() })]);
  const moved = z.object({ path: z.string() });
  const joltAnswer = conflictResolution.nullable();
  const syncOf = () => {
    const s = bridge().sync;
    if (!s) throw new Error("Sync is not available in this window");
    return s;
  };
  // T14: settings replies are strict, so nothing the page receives can carry a key, even by mistake.
  const settingsLoad = z.object({ settings: settingsSchema, notice: z.string().nullable(), claudeKeySet: z.boolean() }).strict();
  const settingsError = z.object({ field: z.string(), message: z.string() }).strict();
  const saveResult = z.union([z.object({ ok: z.literal(true), settings: settingsSchema, claudeKeySet: z.boolean() }).strict(), z.object({ ok: z.literal(false), errors: z.array(settingsError) }).strict()]);
  const saveInput = z.object({ settings: z.unknown().refine((v) => v !== undefined && v !== null && typeof v === "object"), claudeKey: z.union([z.string(), z.null()]).optional() }).strict();
  const libraryRecord = z.object({ id: z.string().min(1), name: z.string().min(1), root: z.string().min(1), scope: z.enum(["local", "shared"]), isObsidianVault: z.boolean() }).strict();
  const libraryName = z.string().trim().min(1).max(80);
  const libraryAdd = z.object({ name: libraryName, root: z.string().min(1), scope: z.enum(["local", "shared"]) }).strict();
  const libraryId = z.string().min(1);
  const settingsOf = () => {
    const s = get()?.settings;
    if (!s) throw new Error("Settings are not available in this window");
    return s;
  };
  const adminOf = () => {
    const a = get()?.libraryAdmin;
    if (!a) throw new Error("Library settings are not available in this window");
    return a;
  };
  /** An error from the bridge, with the key (if any) cut out of its text. */
  const scrubbed = (e: unknown, key: string | null | undefined): Error => {
    const m = e instanceof Error ? e.message : String(e);
    return new Error(key ? m.split(key).join("[key]") : m);
  };
  // T9: the integrations member. Every reply is checked; a clip flagged secret never gets past here (A, defence in depth).
  const integrationsOf = () => {
    const i = get()?.integrations;
    if (!i) throw new Error("Jolt, Frag and Send to Collide are not available in this window (no Netting integrations)");
    return i;
  };
  const fromBase64 = (b64: string): Uint8Array => {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const clipList = z.array(z.unknown());
  function toClips(reply: unknown): { clips: Clip[]; hidden: number } {
    const out: Clip[] = [];
    let hidden = 0;
    for (const raw of clipList.parse(reply)) {
      if (isFlagged(raw)) {
        hidden++;
        continue;
      }
      const c = hostClip.parse(raw);
      const clip: Clip = { id: c.id, kind: c.kind, app: c.app, device: c.device, createdAt: c.createdAt };
      if (c.text !== undefined) clip.text = c.text;
      if (c.mime !== undefined) clip.mime = c.mime;
      if (c.kind === "image") clip.bytes = fromBase64(c.dataBase64!);
      out.push(clip);
    }
    return { clips: out, hidden };
  }
  function toSession(reply: unknown): FragSession {
    const s = hostFragSession.parse(reply);
    return {
      id: s.id,
      title: s.title,
      startedAt: s.startedAt,
      ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
      device: s.device,
      summary: s.summary,
      shots: s.shots.map((x) => ({ id: x.id, name: x.name, mime: x.mime, bytes: fromBase64(x.dataBase64) })),
    };
  }
  const revealArg = z.object({ library: z.string().min(1), path: z.string() });
  const openArg = z.object({ app: z.literal(HANDOFF_APP), library: z.string().min(1), path: z.string().min(1) });
  const clipLimit = z.number().int().min(1).max(500);
  const fragId = z.string().min(1).max(200);

  // T10: AI requests and answers, checked both ways; only the contract's keys cross the bridge.
  const aiStatusReply = z.object({ host: z.boolean(), claude: z.boolean() });
  const aiRunReply = z.object({ service: z.enum(["core", "claude"]), text: z.string() });
  const storeOrigin = z.object({ origin: z.literal("ai").optional() }).strict();
  const writeOpts = z.object({ baseRev: z.string(), origin: z.literal("ai").optional() }).strict();
  const aiOf = () => {
    const a = get()?.ai;
    if (!a) throw new Error("AI is not available in this window");
    return a;
  };

  const watchEvent = z.object({ type: z.enum(["create", "change", "delete"]), path: z.string() });

  // T16: transcription replies and requests, checked both ways.
  const transcribeStatus = z.object({ host: z.boolean(), model: z.string().nullable() });
  const cleanRel = z
    .string()
    .min(1)
    .max(4096)
    .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === ".." || s === "." || s === ""), "a clean library-relative path");
  const startReq = z.object({ library: z.string().min(1).max(200), path: cleanRel });
  const jobReply = z.object({ id: z.string().min(1), state: z.enum(["queued", "running", "done", "failed"]), path: z.string(), transcriptPath: z.string().optional() });
  const transcribeOf = () => {
    const t = get()?.transcribe;
    if (!t) throw new Error("Transcription is not available in this window");
    return t;
  };
  const desktop: Platform = {
    audio: {
      status: async () => {
        try {
          const a = (get() as { audio?: unknown } | undefined)?.audio;
          return { available: typeof a === "object" && a !== null && (a as { version?: unknown }).version === 1 };
        } catch {
          return { available: false };
        }
      },
    },
    transcribe: {
      status: async () => {
        try {
          const t = get()?.transcribe;
          if (!t) return { host: false, model: null };
          const r = transcribeStatus.safeParse(await t.status());
          return r.success ? { host: r.data.host, model: r.data.model } : { host: false, model: null };
        } catch {
          return { host: false, model: null };
        }
      },
      start: async (req) => {
        const r = startReq.parse(req);
        const out = z.object({ jobId: z.string().min(1) }).parse(await transcribeOf().start({ library: r.library, path: r.path }));
        return { jobId: out.jobId };
      },
      job: async (id) => {
        const jid = z.string().min(1).max(200).parse(id);
        const j = jobReply.parse(await transcribeOf().job(jid));
        return { id: j.id, state: j.state, path: j.path, ...(j.transcriptPath !== undefined ? { transcriptPath: j.transcriptPath } : {}) };
      },
    },
    ink: {
      status: async () => {
        try {
          const i = (get() as { ink?: unknown } | undefined)?.ink;
          return { available: typeof i === "object" && i !== null && (i as { version?: unknown }).version === 1 };
        } catch {
          return { available: false };
        }
      },
    },
    libraries: async (): Promise<LibraryView[]> => z.array(libraryView).parse(await bridge().libraries()),
    info: async () => {
      const i = await bridge().info();
      return { kind: "desktop", version: i.version };
    },
    store: {
      list: async (library, folder): Promise<StoreEntry[]> => z.array(entry).parse(await bridge().store.list(library, folder)),
      read: async (library, path) => read.parse(await bridge().store.read(library, path)),
      create: async (library, path, b, opts) => {
        // T10: the fourth argument only when an origin is given; otherwise exactly as before.
        const o = opts === undefined ? undefined : storeOrigin.parse(opts);
        return created.parse(await (o?.origin ? bridge().store.create(library, path, b, { origin: o.origin }) : bridge().store.create(library, path, b)));
      },
      write: async (library, path, b, opts): Promise<StoreWriteResult> => {
        const o = writeOpts.parse(opts);
        return written.parse(await bridge().store.write(library, path, b, o.origin ? { baseRev: o.baseRev, origin: o.origin } : { baseRev: o.baseRev }));
      },
      rename: async (library, path, newName) => moved.parse(await bridge().store.rename(library, path, newName)),
      mkdir: async (library, path) => void (await bridge().store.mkdir(library, path)),
      move: async (library, path, to) => moved.parse(await bridge().store.move(library, path, to)),
      delete: async (library, path) => trashed.parse(await bridge().store.delete(library, path)),
      restore: async (library, trashPath) => moved.parse(await bridge().store.restore(library, trashPath)),
      listTrash: async (library): Promise<TrashItem[]> => z.array(trashItem).parse(await bridge().store.listTrash(library)),
      purge: async (library, trashPath) => void (await bridge().store.purge(library, trashPath)),
      transfer: async (from, path, to, toPath) => moved.parse(await bridge().store.transfer(from, path, to, toPath)),
    },
    watch: (library, cb, onError) =>
      bridge().watch(
        library,
        (e) => {
          const r = watchEvent.safeParse(e);
          if (r.success) cb(r.data as StoreWatchEvent);
        },
        (message) => onError?.(new Error(typeof message === "string" ? message : "invalid: watch failed")),
      ),
    sync: {
      state: async () => {
        const s = bridge().sync;
        return s ? syncSnapshot.parse(await s.state()) : null;
      },
      onChange: (cb) => {
        const s = bridge().sync;
        if (!s?.onChange) return () => undefined;
        return s.onChange((x) => {
          const r = syncSnapshot.safeParse(x);
          if (r.success) cb(r.data);
        });
      },
      conflict: async (library, path) => {
        const s = syncOf();
        if (!s.conflict) throw new Error("Sync is not available in this window");
        return conflictRequest.nullable().parse(await s.conflict(library, path));
      },
      resolve: async (library, path, r) => {
        const checked = conflictResolution.parse(r);
        const s = syncOf();
        if (!s.resolve) throw new Error("Sync is not available in this window");
        return resolveResult.parse(await s.resolve(library, path, checked));
      },
    },
    jolt: {
      resolveConflict: async (req) => {
        const j = get()?.jolt;
        if (j && typeof j.resolveConflict === "function") return joltAnswer.parse(await j.resolveConflict(req));
        return joltAnswer.parse(await askInAppWindow(req));
      },
    },
    searchCache: {
      load: async () => {
        const c = bridge().searchCache;
        return c ? z.string().nullable().parse(await c.load()) : null;
      },
      save: async (text) => {
        const c = bridge().searchCache;
        if (c) await c.save(z.string().parse(text));
      },
    },
    settings: {
      load: async () => {
        const s = get()?.settings;
        if (!s) return null;
        return settingsLoad.parse(await s.load()) as never;
      },
      save: async (input) => {
        const checked = saveInput.parse(input);
        const s = settingsOf();
        const out: { settings: unknown; claudeKey?: string | null } = { settings: checked.settings };
        if (checked.claudeKey !== undefined) out.claudeKey = checked.claudeKey;
        let reply: unknown;
        try {
          reply = await s.save(out);
        } catch (e) {
          throw scrubbed(e, checked.claudeKey);
        }
        const r = saveResult.safeParse(reply);
        if (!r.success) throw new Error("invalid: the settings reply was not the expected shape");
        return r.data as never;
      },
    },
    libraryAdmin: {
      list: async (): Promise<LibraryRecord[]> => z.array(libraryRecord).parse(await adminOf().list()),
      add: async (input) => {
        const i = libraryAdd.parse(input);
        return libraryRecord.parse(await adminOf().add(i));
      },
      remove: async (id) => {
        const i = libraryId.parse(id);
        await adminOf().remove(i);
      },
      rename: async (id, name) => {
        const i = libraryId.parse(id);
        const n = libraryName.parse(name);
        return libraryRecord.parse(await adminOf().rename(i, n));
      },
      pick: async () => z.string().nullable().parse(await adminOf().pick()),
    },
    integrations: {
      status: async (): Promise<IntegrationStatus> => {
        try {
          const i = get()?.integrations;
          if (!i) return { agent: false, host: false };
          const r = integrationStatus.safeParse(await i.status());
          return r.success ? { agent: r.data.agent, host: r.data.host } : { agent: false, host: false };
        } catch {
          return { agent: false, host: false };
        }
      },
      jolt: {
        pick: async (req) => {
          const { types } = pickRequest.parse(req);
          const p = joltPick.nullable().parse(await integrationsOf().jolt.pick({ types }));
          return p === null ? null : { scope: p.scope, path: p.path, name: p.name, ...(p.device !== undefined ? { device: p.device } : {}) };
        },
        reveal: async (req) => {
          const { library, path } = revealArg.parse(req);
          await integrationsOf().jolt.reveal({ library, path });
        },
      },
      apps: {
        open: async (req) => {
          const { library, path } = openArg.parse(req);
          // One way (O12): the answer is not read.
          await integrationsOf().apps.open({ app: HANDOFF_APP, library, path });
        },
      },
      clips: async (limit = 50) => toClips(await integrationsOf().clips(clipLimit.parse(limit))).clips,
      listClips: async (limit = 50) => toClips(await integrationsOf().clips(clipLimit.parse(limit))),
      frag: {
        sessions: async () => z.array(fragSessionInfo).parse(await integrationsOf().frag.sessions()).map((s) => ({ ...s })),
        session: async (id) => toSession(await integrationsOf().frag.session(fragId.parse(id))),
      },
    },
    ai: {
      status: async () => {
        const a = get()?.ai;
        if (!a) return null;
        try {
          const r = aiStatusReply.safeParse(await a.status());
          return r.success ? { host: r.data.host, claude: r.data.claude } : { host: false, claude: false };
        } catch {
          return { host: false, claude: false };
        }
      },
      run: async (req) => {
        const r = aiRunRequest.parse(req);
        const out: AiRunRequest = { action: r.action, noteId: r.noteId, input: r.input };
        if (r.selection !== undefined) out.selection = r.selection;
        const reply = aiRunReply.safeParse(await aiOf().run(out));
        if (!reply.success) throw new Error("invalid: the AI answer was not the expected shape");
        return { service: reply.data.service, text: reply.data.text };
      },
    },
    onFlushRequest: (flush) => {
      const b = bridge();
      return typeof b.onFlush === "function" ? b.onFlush(async () => (await flush()) === true) : () => undefined;
    },
  };

  /** True inside the Electron window (the preload bridge is there). */
  return desktop;
}

export const desktop: Platform = createBridgePlatform(() => (typeof window !== "undefined" ? window.distill : undefined));
export const hasDesktopBridge = (): boolean => typeof window !== "undefined" && typeof window.distill === "object" && window.distill !== null;
