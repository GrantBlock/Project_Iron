// SPDX-License-Identifier: AGPL-3.0-only
// T3: files on disk for the Shared explorer, in the main process (test/T3-CONTRACT.md section 9):
//   upload({ paths, folder })  window.jolt.files.upload: reads each file and PUTs it to the Shared folder through the Agent;
//                              a name already in the folder is written with its listed version (a stale one is a 409, which
//                              is reported in `failed`, never overwritten).
//   pick()                     Add files: the native multi-select dialog (or, JOLT_E2E only, the paths of setNextPick) and
//                              the picked files' bytes for the page, which uploads them with its own listing's versions.
//   pickImages({ multiple })   T9b Add photos / Add snip: the native open dialog with an image filter (or, JOLT_E2E only, the
//                              paths of setNextPick); only image files (by extension, at most MAX_IMAGE_BYTES each) are read,
//                              and their names and bytes go to the page, which writes them into the .jolt with ifVersion.
//   save({ name, bytes })      Download: the native save dialog, then the bytes are written where the user chose.
// upload reads only paths the last native open dialog returned (or, JOLT_E2E only, the last setNextPick set); any other
// path is refused (review r1). Nothing is sent while Netting is unreachable. Every argument is checked here.
// `fs`, `path` and the dialogs are passed in (nothing here imports Node or Electron).
import { ApiError, MAX_PUT_BYTES, type SharedApi } from "../explorer/api";
import { isSharedPath, join } from "../explorer/paths";
import { MAX_IMAGE_BATCH, MAX_IMAGE_BYTES as IMAGE_CAP, IMAGE_EXTENSIONS as IMAGE_EXT, isImageName } from "../explorer/images";

export interface FilesFs {
  statSync(p: string): { isFile(): boolean; size: number; mtimeMs: number };
  readFileSync(p: string): Uint8Array;
  writeFileSync(p: string, data: Uint8Array): void;
}

export interface FilesPath {
  isAbsolute(p: string): boolean;
  basename(p: string): string;
}

export interface FilesDeps {
  fs: FilesFs;
  path: FilesPath;
  api: SharedApi;
  /** The native open dialog (multi-select); resolves with the chosen paths, [] when cancelled. */
  showOpen(): Promise<string[]>;
  /** T9b: the native open dialog for images (one, or several with `multiple`); [] when cancelled. Absent: showOpen. */
  showOpenImages?(multiple: boolean): Promise<string[]>;
  /** The native save dialog with `name` as the default; resolves with the chosen path, or null when cancelled. */
  showSave(name: string): Promise<string | null>;
  /** True while Netting is unreachable (SPEC J2): upload then refuses and sends nothing. */
  isOffline(): boolean;
}

export interface PickedFile {
  name: string;
  size: number;
  /** ISO date of the file's last change. */
  modifiedAt: string;
  bytes: Uint8Array;
}

export interface UploadResult {
  uploaded: string[];
  failed: { path: string; error: string }[];
}

export interface FilesBridge {
  upload(args: unknown): Promise<UploadResult>;
  pick(): Promise<PickedFile[]>;
  /** T9b: Add photos ({ multiple: true }) / Add snip ({ multiple: false }). */
  pickImages(args: unknown): Promise<PickedFile[]>;
  save(args: unknown): Promise<boolean>;
  /** JOLT_E2E only (__joltMain.setNextPick): the next pick() uses these paths instead of the dialog. */
  setNextPick(paths: unknown): void;
}

/** At most this many files per upload or pick (A). */
export const MAX_FILES = 100;

/** T9b: the image files Add photos / Add snip read (src/explorer/images.ts: by extension, at most 50 MB each, 20 per pick). */
export const IMAGE_EXTENSIONS = IMAGE_EXT;
export const MAX_IMAGE_BYTES = IMAGE_CAP;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createFilesBridge(deps: FilesDeps): FilesBridge {
  let nextPick: string[] | null = null;
  /** The paths the user picked last (the native dialog, or setNextPick): the only ones upload may read. */
  let picked = new Set<string>();

  const checkPaths = (v: unknown): string[] => {
    if (!Array.isArray(v) || v.length === 0 || v.length > MAX_FILES) throw new Error(`Pass between 1 and ${MAX_FILES} file paths.`);
    return v.map((p) => {
      if (typeof p !== "string" || p.length === 0 || p.length > 4096 || p.includes("\0") || !deps.path.isAbsolute(p)) throw new Error("Each file path must be an absolute path on this PC.");
      return p;
    });
  };

  /** Reads one picked or passed file: a regular file of at most MAX_PUT_BYTES. */
  const readOne = (p: string): PickedFile => {
    const st = deps.fs.statSync(p);
    if (!st.isFile()) throw new Error("Not a file.");
    if (st.size > MAX_PUT_BYTES) throw new Error("The file is larger than Jolt sends in one go (512 MB).");
    const bytes = deps.fs.readFileSync(p);
    return { name: deps.path.basename(p), size: bytes.byteLength, modifiedAt: new Date(st.mtimeMs).toISOString(), bytes: new Uint8Array(bytes) };
  };

  return {
    async upload(args) {
      if (!isRecord(args)) throw new Error("upload takes { paths, folder }.");
      const paths = checkPaths(args.paths);
      const folder = args.folder;
      if (!isSharedPath(folder)) throw new Error("folder must be an absolute Shared path.");
      if (deps.isOffline()) throw new Error("Netting is offline: nothing was uploaded. Try again when it is back.");
      const outside = paths.filter((p) => !picked.has(p));
      if (outside.length) throw new Error("Jolt uploads only files you picked in its Add files dialog.");
      if (nextPick && paths.every((p) => nextPick!.includes(p))) nextPick = null;
      const listed = new Map((await deps.api.list(folder)).filter((i) => i.kind === "file").map((i) => [i.name, i.version]));
      const out: UploadResult = { uploaded: [], failed: [] };
      for (const p of paths) {
        try {
          const f = readOne(p);
          const target = join(folder, f.name);
          await deps.api.put(target, f.bytes, listed.get(f.name));
          out.uploaded.push(target);
        } catch (e) {
          const msg = e instanceof ApiError && e.code === "conflict" ? "conflict: the file in Shared changed; nothing was overwritten" : e instanceof Error ? e.message : String(e);
          out.failed.push({ path: p, error: msg });
        }
      }
      return out;
    },
    async pick() {
      const chosen = nextPick ?? (await deps.showOpen());
      nextPick = null;
      if (chosen.length === 0) {
        picked = new Set();
        return [];
      }
      const paths = checkPaths(chosen);
      picked = new Set(paths);
      return paths.map(readOne);
    },
    async pickImages(args) {
      if (!isRecord(args) || typeof args.multiple !== "boolean") throw new Error("pickImages takes { multiple }.");
      const multiple = args.multiple;
      const chosen = nextPick ?? (await (deps.showOpenImages ? deps.showOpenImages(multiple) : deps.showOpen()));
      nextPick = null;
      // These paths are for the page's images only: never for upload.
      picked = new Set();
      if (chosen.length === 0) return [];
      const paths = checkPaths(chosen);
      if (!multiple && paths.length > 1) throw new Error("Add snip takes one image file.");
      if (paths.length > MAX_IMAGE_BATCH) throw new Error(`Jolt adds at most ${MAX_IMAGE_BATCH} images at a time.`);
      const out: PickedFile[] = [];
      for (const p of paths) {
        const name = deps.path.basename(p);
        if (!isImageName(name)) throw new Error(`${name} is not an image file (PNG, JPEG, GIF, WebP or BMP).`);
        const st = deps.fs.statSync(p);
        if (!st.isFile()) throw new Error(`${name} is not a file.`);
        if (st.size > MAX_IMAGE_BYTES) throw new Error(`${name} is larger than Jolt adds to a session (50 MB).`);
        const f = readOne(p);
        // The file may have grown since the stat: the bytes read are checked too (review r1).
        if (f.bytes.byteLength > MAX_IMAGE_BYTES) throw new Error(`${name} is larger than Jolt adds to a session (50 MB).`);
        out.push(f);
      }
      return out;
    },
    async save(args) {
      if (!isRecord(args)) throw new Error("save takes { name, bytes }.");
      const { name, bytes } = args;
      if (typeof name !== "string" || name.length === 0 || name.length > 255 || /[\\/\0]/.test(name)) throw new Error("name must be a file name.");
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_PUT_BYTES) throw new Error("bytes must be the file's content.");
      const target = await deps.showSave(name);
      if (!target) return false;
      deps.fs.writeFileSync(target, bytes);
      return true;
    },
    setNextPick(paths) {
      nextPick = checkPaths(paths);
      picked = new Set(nextPick);
    },
  };
}
