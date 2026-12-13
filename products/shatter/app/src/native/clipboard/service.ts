// T5: clipboard capture in the main process: this PC's local clip history (Copies) for the session in front, Pin /
// Unpin through the runtime (in process on the host, over HTTP on a Connected PC), Pull from the other PCs through the
// host, the answers to their pulls, and the clip limits (Settings → Clipboard, kept in clipboard.json in the user-data
// folder: settings.json's shape is pinned by the T1/T2 tests, A). Electron and Node pieces are passed in.
import { isSafeFileName, type Clip, type PeerReply, type PeerRequest } from "../clip";
import type { ClipsApi } from "../runtime";
import { baseName, createClipboardCapture, type ClipboardCapture } from "./capture";
import { createClipHistory, normalizeLimits, type ClipHistory } from "./history";
import type { ForegroundApp } from "./markdown";
import { peerAnswerer } from "./peer";
import { pinClip } from "./pin";
import type { ClipboardSnapshot, HistoryEntry, LocalClip } from "./types";

export const LIMITS_FILE = "clipboard.json";
export const PULLED_FOLDER = "pulled";
const MB = 1024 * 1024;

export interface ClipLimitsPrefs {
  clipCount: number;
  storageLimitMB: number;
}
export interface PeerClipRow {
  pc: string;
  clip: import("../clip").ClipPreview;
}

export interface ClipboardServiceDeps {
  clipboard: { read(): ClipboardSnapshot };
  foreground: { current(): ForegroundApp | null };
  privacy: { isPrivate(): boolean };
  timers?: { setInterval(fn: () => void, ms: number): unknown; clearInterval(handle: unknown): void };
  now?: () => number;
  fs: {
    existsSync(p: string): boolean;
    readFileSync(p: string, encoding: "utf8"): string;
    readFileSync(p: string): Uint8Array;
    writeFileSync(p: string, data: string | Uint8Array): void;
    mkdirSync(p: string, options: { recursive: true }): unknown;
    rmSync(p: string, options: { recursive: true; force: true }): void;
    statSync(p: string): { size: number; isFile(): boolean };
  };
  path: { join(...parts: string[]): string; dirname(p: string): string };
  userData: () => string;
  /** A temporary folder for Open. */
  tempDir: () => string;
  /** Opens a file with its app (shell.openPath). */
  openPath?: (p: string) => Promise<void>;
  clips: Pick<ClipsApi, "add" | "list" | "remove" | "file" | "peers" | "peerClips" | "pull">;
  sourcePC: () => string;
  /** The Copies changed (for the window). */
  onChanged?: () => void;
}

export interface ClipboardService {
  start(): void;
  stop(): void;
  setActive(sessionId: string | null): void;
  copies(sessionId: string): LocalClip[];
  pin(clipId: string): Promise<Clip>;
  /** Ctrl+Shift+P: pin the newest copy of the session in front (null: nothing to pin). */
  pinLatest(): Promise<Clip | null>;
  unpin(sessionId: string, clipId: string): Promise<void>;
  clipText(sessionId: string, clipId: string): Promise<string | null>;
  open(sessionId: string, clipId: string): Promise<void>;
  peerClips(sessionId: string): Promise<PeerClipRow[]>;
  pull(sessionId: string, pc: string, clipId: string): Promise<LocalClip>;
  limits(): ClipLimitsPrefs;
  setLimits(value: unknown): ClipLimitsPrefs;
  /** This PC's answer to another PC's pull (the runtime relays it). */
  answer(r: PeerRequest): Promise<PeerReply>;
  readonly history: ClipHistory;
}

export function readLimitsPrefs(raw: unknown): ClipLimitsPrefs {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const l = normalizeLimits({ count: typeof r.clipCount === "number" ? r.clipCount : undefined, storageBytes: typeof r.storageLimitMB === "number" && r.storageLimitMB >= 1 ? Math.floor(r.storageLimitMB) * MB : undefined });
  return { clipCount: l.count, storageLimitMB: Math.floor(l.storageBytes / MB) };
}

export function createClipboardService(deps: ClipboardServiceDeps): ClipboardService {
  const file = () => deps.path.join(deps.userData(), LIMITS_FILE);
  const readPrefs = (): ClipLimitsPrefs => {
    try {
      return deps.fs.existsSync(file()) ? readLimitsPrefs(JSON.parse(deps.fs.readFileSync(file(), "utf8"))) : readLimitsPrefs({});
    } catch {
      return readLimitsPrefs({});
    }
  };
  let prefs = readPrefs();
  const pinned = new Set<string>();
  const pulledRoot = () => deps.path.join(deps.userData(), PULLED_FOLDER);
  // A dropped copy is forgotten everywhere; a pulled file (Shatter's own copy) is deleted with its folder.
  const onDrop = (e: HistoryEntry) => {
    pinned.delete(e.clip.id);
    if (e.path && e.clip.id.startsWith("pulled-")) {
      const dir = deps.path.dirname(e.path);
      if (dir === deps.path.join(pulledRoot(), e.clip.id)) deps.fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  const history = createClipHistory({ limits: { count: prefs.clipCount, storageBytes: prefs.storageLimitMB * MB }, onDrop });
  let active: string | null = null;
  let seq = 0;
  const now = deps.now ?? Date.now;
  const changed = () => deps.onChanged?.();
  const readFile = async (p: string) => deps.fs.readFileSync(p);
  const fileSize = (p: string) => {
    try {
      const st = deps.fs.statSync(p);
      return st.isFile() ? st.size : null;
    } catch {
      return null;
    }
  };
  const answer = peerAnswerer({ history, readFile, fileSize });
  const capture: ClipboardCapture = createClipboardCapture({
    clipboard: deps.clipboard,
    foreground: deps.foreground,
    privacy: deps.privacy,
    timers: deps.timers ?? { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>) },
    now,
    sessionId: () => active,
    sourcePC: deps.sourcePC,
    history,
    onClip: changed,
  });

  const pin = async (clipId: string) => {
    const clip = await pinClip({ client: { addClip: (sid, body) => deps.clips.add(sid, body) }, history, readFile, clipId });
    // Pin moves the copy from Copies to Clipboard (A); it stays in the history for the other PCs' pulls.
    pinned.add(clipId);
    changed();
    return clip;
  };

  const hostClip = async (sessionId: string, clipId: string) => {
    const c = (await deps.clips.list(sessionId)).find((x) => x.id === clipId);
    if (!c) throw new Error("That clip is not on the Shatter host any more. It may have been unpinned on another PC.");
    return c;
  };

  return {
    history,
    start: () => capture.start(),
    stop: () => capture.stop(),
    setActive(sessionId) {
      active = typeof sessionId === "string" && sessionId ? sessionId : null;
    },
    copies: (sessionId) => history.list(sessionId).filter((c) => !pinned.has(c.id)),
    pin,
    async pinLatest() {
      if (!active) return null;
      const latest = history.list(active).find((c) => !pinned.has(c.id) && !c.flagged);
      return latest ? pin(latest.id) : null;
    },
    unpin: (sessionId, clipId) => deps.clips.remove(sessionId, clipId),
    async clipText(sessionId, clipId) {
      const c = await hostClip(sessionId, clipId);
      if ((c.type !== "markdown" && c.type !== "text") || !c.files[0] || c.pullOnly) return null;
      return new TextDecoder().decode(await deps.clips.file(sessionId, clipId, c.files[0].name));
    },
    async open(sessionId, clipId) {
      const c = await hostClip(sessionId, clipId);
      if (!deps.openPath) throw new Error("Open is not available on this PC.");
      if (c.pullOnly || !c.files.length) throw new Error("This clip is kept on its PC for pulling; Pull it first.");
      const name = c.type === "snip" && c.files.some((f) => f.name === "export.png") ? "export.png" : c.files[0].name;
      const dir = deps.path.join(deps.tempDir(), "Shatter", clipId.replace(/[^A-Za-z0-9_-]/g, ""));
      deps.fs.mkdirSync(dir, { recursive: true });
      const target = deps.path.join(dir, baseName(name));
      deps.fs.writeFileSync(target, await deps.clips.file(sessionId, clipId, name));
      await deps.openPath(target);
    },
    async peerClips(sessionId) {
      // Every PC is asked at once; a PC that does not answer is left out.
      const pcs = await deps.clips.peers();
      const answers = await Promise.allSettled(pcs.map((pc) => deps.clips.peerClips(sessionId, pc)));
      return answers.flatMap((a, i) => (a.status === "fulfilled" ? a.value.map((clip) => ({ pc: pcs[i], clip })) : []));
    },
    async pull(sessionId, pc, clipId) {
      const got = await deps.clips.pull(sessionId, pc, clipId);
      const p = got.clip;
      const data = got.files[0]?.data ?? (got.text !== null ? new TextEncoder().encode(got.text) : null);
      const id = `pulled-${now().toString(36)}-${(++seq).toString(36)}`;
      let path: string | null = null;
      if (p.type === "file" && data) {
        // A pulled file is saved under the user-data folder and kept by reference, as a copied file is.
        const dir = deps.path.join(pulledRoot(), id);
        deps.fs.mkdirSync(dir, { recursive: true });
        const name = baseName(got.files[0]?.name ?? p.name);
        path = deps.path.join(dir, isSafeFileName(name) ? name : "pulled-file");
        deps.fs.writeFileSync(path, data);
      }
      const clip: LocalClip = {
        id,
        sessionId,
        type: p.type,
        origin: p.origin === "collide" ? "other-app" : p.origin,
        name: p.name,
        preview: p.preview,
        text: got.text,
        files: p.files.map((f) => ({ ...f })),
        // A pulled file is Shatter's own copy on this PC, so it counts toward the storage limit (review round 1).
        size: data?.length ?? 0,
        sourcePC: p.sourcePC || pc,
        createdAt: new Date(now()).toISOString(),
        scope: "local",
        flagged: false,
        reasons: [],
      };
      history.add({ clip, data: p.type === "file" ? null : data, path });
      changed();
      return clip;
    },
    limits: () => ({ ...prefs }),
    setLimits(value) {
      prefs = readLimitsPrefs(value);
      deps.fs.mkdirSync(deps.userData(), { recursive: true });
      deps.fs.writeFileSync(file(), `${JSON.stringify(prefs, null, 2)}\n`);
      history.setLimits({ count: prefs.clipCount, storageBytes: prefs.storageLimitMB * MB });
      changed();
      return { ...prefs };
    },
    answer,
  };
}
