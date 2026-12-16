// S2: main's side of a Collide tab: open and save a .collide, a snip (a markup folder's source.png) or a Markdown file,
// only inside the session's own folder or a Collide save folder (Settings -> Collide folders). The page sends ids and paths
// only; every path is resolved (isInsideFolder) and checked again on disk with realpath, so a symbolic link or a linked
// folder that leaves the allowed folders is refused. Save writes exactly the bytes Collide's own writer produced on the
// page (main never builds Collide bytes). Node pieces are passed in. Contract: ../../../../tickets/S2-CONTRACT.md section 3.
import type nodeFs from "node:fs";
import type nodePath from "node:path";
import { ClipSchema } from "../clip";
import { baseName, checkSaveBytes, clipSource, fileKind, isInsideFolder, saveTarget, type CollideFormat } from "../../collide/files";

export interface CollideTabFilesDeps {
  fs: Pick<typeof nodeFs, "readFileSync" | "writeFileSync" | "realpathSync" | "lstatSync" | "statSync" | "existsSync" | "readdirSync" | "mkdirSync" | "renameSync"> & Partial<Pick<typeof nodeFs, "rmSync">>;
  path: typeof nodePath;
  /** <save location>/<slug>, null for an unknown session (or on a Connected PC, which keeps no session folders). */
  sessionFolder(sessionId: string): string | null;
  /** Settings -> Collide folders (collide/folders.ts readFolderList().folders). */
  collideFolders(): string[];
}

export type CollideRef = { sessionId: string; clipId: string } | { sessionId: string; file: string };
export interface CollideOpened {
  file: string;
  name: string;
  format: CollideFormat;
  bytes: Uint8Array;
  /** The text of the annotations.json beside a snip's source.png (not parsed here). */
  annotations?: string;
}
export interface CollideTabFiles {
  open(ref: unknown): CollideOpened;
  save(ref: unknown, bytes: unknown): { file: string };
}

/** The most a Collide tab opens (A: Collide's own unpacked limit). */
export const MAX_OPEN_BYTES = 256 * 1024 * 1024;
/** The largest clip record (`<clipId>.json`) read (A: a Clip is a few hundred bytes). */
export const MAX_CLIP_RECORD_BYTES = 1024 * 1024;
const CLIP_ID = /^[A-Za-z0-9_-]{1,128}$/;
const ANNOTATIONS = "annotations.json";

const refused = (file: string) =>
  new Error(`${file} is not in the session folder or a Collide folder, so Shatter does not open or save it there. Move the file into the session's folder or a Collide folder (Settings -> Collide folders), then open it again.`);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createCollideTabFiles(deps: CollideTabFilesDeps): CollideTabFiles {
  const { fs, path } = deps;

  const sessionOf = (ref: unknown): { ref: Record<string, unknown>; sessionId: string; folder: string } => {
    if (!isObject(ref) || typeof ref.sessionId !== "string" || !ref.sessionId) throw new Error("Shatter could not tell which session the file belongs to. Open the session, then try again.");
    const folder = deps.sessionFolder(ref.sessionId);
    if (!folder) throw new Error("That session is not on this PC's Shatter host. Open the file from a session of this PC.");
    return { ref, sessionId: ref.sessionId, folder };
  };

  const real = (p: string): string | null => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  const exists = (p: string): boolean => {
    try {
      fs.lstatSync(p);
      return true;
    } catch {
      return false;
    }
  };

  /** The allowed path of `file` (as given, resolved) and its real path on disk; throws the refusal. */
  const check = (folder: string, file: unknown): { file: string; real: string } => {
    if (typeof file !== "string" || !file || !path.isAbsolute(file)) throw refused(typeof file === "string" && file ? file : "That file");
    const roots = [folder, ...deps.collideFolders()].filter((r) => typeof r === "string" && r && path.isAbsolute(r));
    const resolved = path.resolve(file);
    if (!roots.some((r) => isInsideFolder(path, r, resolved))) throw refused(file);
    // Second check, on disk: the file itself (or, for a file not written yet, its folder) after every link.
    let onDisk: string | null;
    if (exists(resolved)) onDisk = real(resolved);
    else {
      const dir = real(path.dirname(resolved));
      onDisk = dir ? path.join(dir, path.basename(resolved)) : null;
    }
    if (!onDisk) throw refused(file);
    const realRoots = roots.map((r) => real(r) ?? path.resolve(r));
    if (!realRoots.some((r) => isInsideFolder(path, r, onDisk))) throw refused(file);
    return { file: resolved, real: onDisk };
  };

  const readFile = (p: { file: string; real: string }): Uint8Array => {
    let st: ReturnType<typeof fs.statSync>;
    try {
      st = fs.statSync(p.real);
    } catch {
      throw new Error(`${baseName(p.file)} is not there any more. It may have been moved or deleted; open it again from where it is now.`);
    }
    if (!st.isFile()) throw new Error(`${baseName(p.file)} is not a file. Open a .collide, a snip or a Markdown file.`);
    if (st.size > MAX_OPEN_BYTES) throw new Error(`${baseName(p.file)} is larger than 256 MB, so Shatter does not open it. Open a smaller file.`);
    return new Uint8Array(fs.readFileSync(p.real));
  };

  /** The PNG's saved .collide wins when it exists (saved work is not lost when the clip is opened again). */
  const preferSaved = (folder: string, file: string): string => {
    if (fileKind(file) !== "png") return file;
    const sibling = saveTarget(file)!.file;
    return exists(sibling) ? check(folder, sibling).file : file;
  };

  const openFile = (folder: string, file: string): CollideOpened => {
    const chosen = check(folder, preferSaved(folder, check(folder, file).file));
    const name = baseName(chosen.file);
    const format = fileKind(name);
    if (!format) throw new Error(`${name} is not a file a markup tab opens. Open a .collide, a .png snip or a .md file.`);
    const out: CollideOpened = { file: chosen.file, name, format, bytes: readFile(chosen) };
    if (format === "png" && name.toLowerCase() === "source.png") {
      const json = path.join(path.dirname(chosen.file), ANNOTATIONS);
      if (exists(json)) {
        try {
          out.annotations = new TextDecoder().decode(readFile(check(folder, json)));
        } catch {
          /* (A) an annotations.json that is a link out, or unreadable: the snip opens without it */
        }
      }
    }
    return out;
  };

  return {
    open(ref) {
      const { ref: r, folder } = sessionOf(ref);
      if ("clipId" in r) {
        const id = r.clipId;
        if (typeof id !== "string" || !CLIP_ID.test(id)) throw new Error("That clip id is not valid. Open the clip from the Clipboard list.");
        const json = path.join(folder, "clips", `${id}.json`);
        if (!fs.existsSync(json)) throw new Error("That clip is not in the session any more. Pick another clip.");
        const unreadable = () => new Error("That clip's record cannot be read. Pin it again from the PC it came from.");
        let record: unknown;
        try {
          if (fs.statSync(json).size > MAX_CLIP_RECORD_BYTES) throw unreadable();
          record = JSON.parse(new TextDecoder().decode(new Uint8Array(fs.readFileSync(json))));
        } catch {
          throw unreadable();
        }
        const parsed = ClipSchema.safeParse(record);
        if (!parsed.success) throw unreadable();
        const name = clipSource(parsed.data.type, parsed.data.files.map((f) => f.name));
        if (!name) throw new Error(`${parsed.data.name} is not a snip, a Markdown file or a .collide file, so it does not open in a markup tab.`);
        return openFile(folder, path.join(folder, "clips", id, name));
      }
      return openFile(folder, r.file as string);
    },
    save(ref, bytes) {
      const { ref: r, folder } = sessionOf(ref);
      if (typeof r.file !== "string") throw refused("That file");
      const target = saveTarget(r.file);
      if (!target) throw new Error(`${baseName(r.file)} is not a file a markup tab saves. Only .collide, .png snips (saved as .collide) and .md files are saved.`);
      const at = check(folder, target.file);
      const data = checkSaveBytes(target.format, bytes, at.file);
      if (data.length > MAX_OPEN_BYTES) throw new Error(`${baseName(at.file)} was not saved: it would be larger than 256 MB. Remove some pictures or items, then save again.`);
      // A temporary name in the same folder (never an existing file: "wx"), then a rename over the target: a failed or
      // partial write is removed and never leaves half a file.
      const tmp = path.join(path.dirname(at.real), `.${path.basename(at.real)}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.saving`);
      try {
        fs.writeFileSync(tmp, data, { flag: "wx" });
        fs.renameSync(tmp, at.real);
      } catch (e) {
        fs.rmSync?.(tmp, { force: true });
        throw e;
      }
      return { file: at.file };
    },
  };
}
