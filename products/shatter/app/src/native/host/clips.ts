// T4: communal clips on the Shatter host (D19), in the session's folder:
//   <save>/<slug>/clips/<clipId>.json   the Clip (zod-checked)
//   <save>/<slug>/clips/<clipId>/<file> the bytes (none for a pull-only clip, D20)
// Every path is resolved inside the session's clips folder; file names are plain names (clip.ts). A markdown clip
// whose text the safety filter flags is refused: nothing is written. `fs` and `path` are passed in.
import { check, newId } from "../session";
import { ClipSchema, NewClipSchema, SNIP_FILES, type Clip, type NewClip } from "../clip";
import { classify } from "../safety";
import { resolveInsideWith, type SessionStorage } from "./storage";
import type nodePath from "node:path";

export interface ClipsFs {
  existsSync(p: string): boolean;
  readFileSync(p: string, encoding: "utf8"): string;
  readFileSync(p: string): Uint8Array;
  writeFileSync(p: string, data: string | Uint8Array): void;
  renameSync(from: string, to: string): void;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  readdirSync(p: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean; isFile(): boolean }[];
  rmSync(p: string, options: { recursive: true; force: true }): void;
}

/** A refused clip: 400 (bad fields) or 422 (the safety filter flagged it). */
export class ClipError extends Error {
  constructor(
    readonly status: 400 | 422,
    message: string,
  ) {
    super(message);
    this.name = "ClipError";
  }
}

export interface ClipStore {
  /** Store a new clip; null when there is no such session. Throws ClipError when refused. */
  add(sessionId: string, input: unknown, now?: number): Clip | null;
  /** Oldest first; null when there is no such session. */
  list(sessionId: string): Clip[] | null;
  /** A stored file's bytes, or null (no session, clip or file; a pull-only clip). */
  file(sessionId: string, clipId: string, name: string): Uint8Array | null;
  /** T5 (Unpin): remove a stored clip and its files; false when there is no such session or clip. */
  remove(sessionId: string, clipId: string): boolean;
}

export const CLIPS_FOLDER = "clips";
const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** base64 → bytes without Node's Buffer (the zod schema already checked the alphabet). */
export function fromBase64(b64: string): Uint8Array {
  const B = (globalThis as { Buffer?: { from(s: string, e: string): Uint8Array } }).Buffer;
  if (B) return new Uint8Array(B.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function createClipStore(deps: { fs: ClipsFs; path: Pick<typeof nodePath, "resolve" | "relative" | "isAbsolute" | "join" | "sep">; storage: SessionStorage }): ClipStore {
  const { fs, path, storage } = deps;
  const clipsDir = (sessionId: string): string | null => {
    const dir = storage.dirOf(sessionId);
    return dir ? path.join(dir, CLIPS_FOLDER) : null;
  };
  const inside = (dir: string, ...parts: string[]) => resolveInsideWith(path, dir, ...parts);
  const read = (dir: string, clipId: string): Clip | null => {
    if (!ID.test(clipId)) return null;
    const file = inside(dir, `${clipId}.json`);
    if (!fs.existsSync(file)) return null;
    try {
      return check(ClipSchema, JSON.parse(fs.readFileSync(file, "utf8")), file);
    } catch {
      return null;
    }
  };

  return {
    add(sessionId, input, now = Date.now()) {
      const dir = typeof sessionId === "string" ? clipsDir(sessionId) : null;
      if (!dir) return null;
      const r = NewClipSchema.safeParse(input);
      if (!r.success) throw new ClipError(400, `The clip is not valid: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      const c: NewClip = r.data;
      const pullOnly = c.pullOnly === true;
      const order = (n: string) => (c.type === "snip" ? (SNIP_FILES as readonly string[]).indexOf(n) : 0);
      const files = [...c.files].sort((a, b) => order(a.name) - order(b.name)).map((f) => ({ name: f.name, bytes: f.data !== undefined ? fromBase64(f.data) : null, size: f.size ?? 0 }));
      // T5: a masked clip is never pinned (improvement 9).
      if (c.flagged === true) throw new ClipError(422, "The clip was masked because it holds a password, key or token, so Shatter does not share it.");
      if ((c.type === "markdown" || c.type === "text") && !pullOnly) {
        const text = new TextDecoder().decode(files[0].bytes!);
        if (classify(text).flagged) throw new ClipError(422, `The ${c.type === "markdown" ? "Markdown" : "text"} holds a password, key or token, so Shatter does not share it.`);
      }
      if (c.type === "snip" && !pullOnly) {
        try {
          JSON.parse(new TextDecoder().decode(files.find((f) => f.name === "annotations.json")!.bytes!));
        } catch {
          throw new ClipError(400, "The clip is not valid: annotations.json is not JSON.");
        }
      }
      let id = newId().replace(/[^A-Za-z0-9_-]/g, "");
      while (fs.existsSync(inside(dir, `${id}.json`))) id = newId().replace(/[^A-Za-z0-9_-]/g, "");
      const clip = check(
        ClipSchema,
        {
          id,
          sessionId,
          type: c.type,
          origin: c.origin,
          name: c.name,
          sourcePC: c.sourcePC,
          createdAt: new Date(now).toISOString(),
          scope: "communal",
          pullOnly,
          flagged: false,
          files: files.map((f) => ({ name: f.name, size: f.bytes ? f.bytes.length : f.size })),
        },
        "The clip",
      );
      fs.mkdirSync(dir, { recursive: true });
      if (!pullOnly) {
        const fileDir = inside(dir, id);
        fs.mkdirSync(fileDir, { recursive: true });
        for (const f of files) fs.writeFileSync(inside(fileDir, f.name), f.bytes!);
      }
      // The Clip last, written whole: a listed clip always has its files.
      const json = inside(dir, `${id}.json`);
      fs.writeFileSync(`${json}.tmp`, `${JSON.stringify(clip, null, 2)}\n`);
      fs.renameSync(`${json}.tmp`, json);
      return clip;
    },
    list(sessionId) {
      const dir = typeof sessionId === "string" ? clipsDir(sessionId) : null;
      if (!dir) return null;
      if (!fs.existsSync(dir)) return [];
      const out: Clip[] = [];
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!d.isFile() || !d.name.endsWith(".json")) continue;
        const c = read(dir, d.name.slice(0, -5));
        if (c && c.sessionId === sessionId) out.push(c);
      }
      return out.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1));
    },
    file(sessionId, clipId, name) {
      const dir = typeof sessionId === "string" ? clipsDir(sessionId) : null;
      if (!dir) return null;
      const c = read(dir, clipId);
      if (!c || c.pullOnly || !c.files.some((f) => f.name === name)) return null;
      const p = inside(dir, clipId, name);
      return fs.existsSync(p) ? fs.readFileSync(p) : null;
    },
    remove(sessionId, clipId) {
      const dir = typeof sessionId === "string" ? clipsDir(sessionId) : null;
      if (!dir || typeof clipId !== "string" || !read(dir, clipId)) return false;
      // The Clip first, so a half-removed clip is never listed; then its files.
      fs.rmSync(inside(dir, `${clipId}.json`), { recursive: true, force: true });
      fs.rmSync(inside(dir, clipId), { recursive: true, force: true });
      return true;
    },
  };
}
