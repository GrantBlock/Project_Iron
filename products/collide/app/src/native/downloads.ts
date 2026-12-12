// Grant 2026-12-12: Save, Save as and Copy write real files.
// - Save writes the tab's file straight into the Downloads folder, no dialog. A file Collide wrote there this run is
//   overwritten (Save again = the same file); (A) any other file of that name is left alone and the next free name is
//   used (`name-2.md`, ...), so Save never replaces a file Collide did not write.
// - Save as shows the save dialog, starting in Downloads with the suggested name. Resolves with the path chosen (the
//   page renames the tab to it), or null if cancelled.
// - Copy (Markdown and PDF tabs) writes the file into a Collide folder in the temp folder and puts that file on the
//   clipboard, so it pastes into a chat as an attachment. How the file gets onto the clipboard depends on the system:
//   `fileClipboardCommand` says what to run; Linux has no command and main.cjs writes `text/uri-list` instead.
// Nothing here imports Node or Electron: they are passed in, so the tests run with a temp folder and fakes.

import { isFolderName, type MarkupPath } from "./markups";

/** Nothing bigger than this is written (A). */
export const MAX_FILE_BYTES = 512 * 1024 * 1024;
/** The folder in the temp folder that holds the files Copy puts on the clipboard. */
export const CLIPBOARD_FOLDER = "Collide-clipboard";

export interface DownloadsFs {
  mkdirSync(dir: string, options: { recursive: true }): unknown;
  writeFileSync(file: string, data: Uint8Array | string): void;
  existsSync(p: string): boolean;
}

export interface SaveDialogOptions {
  title: string;
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
}

export interface DownloadsDeps {
  fs: DownloadsFs;
  path: MarkupPath & { basename(p: string): string; extname(p: string): string; dirname(p: string): string };
  /** Main process: `app.getPath("downloads")`. Asked on every call. */
  downloads: () => string;
  /** Main process: `app.getPath("temp")`. */
  temp: () => string;
  /** Main process: `dialog.showSaveDialog` on the editor window. */
  showSaveDialog: (options: SaveDialogOptions) => Promise<{ canceled: boolean; filePath?: string }>;
  /** Put this file (a full path) on the clipboard as a file. Rejects with the cause and the fix. */
  putFile: (file: string) => Promise<void>;
}

/** What the bridge's `downloads.*` channels call. Arguments arrive from the page, so they are `unknown` until checked. */
export interface Downloads {
  /** Write `data` as `name` in Downloads. Resolves with the file's path. */
  save(name: unknown, data: unknown): string;
  /** The save dialog, starting in Downloads at `name`. Resolves with the path written, or null if cancelled. */
  saveAs(name: unknown, data: unknown): Promise<string | null>;
  /** Write `data` as `name` in the temp folder and put that file on the clipboard. Resolves with its path. */
  copyFile(name: unknown, data: unknown): Promise<string>;
}

export class DownloadsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadsError";
  }
}

const isBytes = (v: unknown): v is Uint8Array => ArrayBuffer.isView(v) && Object.prototype.toString.call(v) === "[object Uint8Array]";
const detailOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `notes.md` → `notes-2.md`; `notes` → `notes-2`. */
export function numbered(name: string, n: number): string {
  const m = /^(.*?)(\.[^.]+)?$/.exec(name);
  const stem = m?.[1] || name;
  return `${stem}-${n}${m?.[2] ?? ""}`;
}

/** What to run to put `file` on the clipboard as a file, per system; null = no command (main.cjs writes text/uri-list). */
export function fileClipboardCommand(platform: string, file: string): { command: string; args: string[]; env?: Record<string, string> } | null {
  // The path goes in through the environment (Windows) or as an argument (macOS), never into the script's text.
  if (platform === "win32") {
    return {
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -LiteralPath $env:COLLIDE_CLIPBOARD_FILE"],
      env: { COLLIDE_CLIPBOARD_FILE: file },
    };
  }
  if (platform === "darwin") {
    return { command: "osascript", args: ["-e", "on run argv", "-e", "set the clipboard to (POSIX file (item 1 of argv))", "-e", "end run", file] };
  }
  return null;
}

export function createDownloads(deps: DownloadsDeps): Downloads {
  const { fs, path } = deps;
  /** Files written this run (Save and Save as): Save may overwrite these and only these. */
  const written = new Set<string>();

  const checkName = (name: unknown): string => {
    if (!isFolderName(path, name) || name.length > 160 || name.startsWith(".")) {
      throw new DownloadsError(`Could not save: "${String(name)}" is not a file name Collide can use. Rename the file and try again.`);
    }
    return name;
  };
  const checkData = (data: unknown): Uint8Array | string => {
    if (typeof data !== "string" && !isBytes(data)) throw new DownloadsError("Could not save: the page sent no file. Try again.");
    if ((typeof data === "string" ? data.length : data.byteLength) > MAX_FILE_BYTES) throw new DownloadsError("Could not save: the file is over 512 MB.");
    return data;
  };
  const write = (file: string, data: Uint8Array | string, what: string) => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    } catch (e) {
      throw new DownloadsError(`Could not write ${path.basename(file)} to ${what} (${detailOf(e)}). Check the folder is there and not read-only, then try again.`);
    }
  };

  return {
    save(name, data) {
      const n = checkName(name);
      const d = checkData(data);
      const folder = path.resolve(deps.downloads());
      let file = path.join(folder, n);
      for (let i = 2; fs.existsSync(file) && !written.has(file); i++) file = path.join(folder, numbered(n, i));
      write(file, d, "Downloads");
      written.add(file);
      return file;
    },
    async saveAs(name, data) {
      const n = checkName(name);
      const d = checkData(data);
      const ext = path.extname(n).slice(1);
      const r = await deps.showSaveDialog({
        title: "Save as",
        defaultPath: path.join(path.resolve(deps.downloads()), n),
        filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [],
      });
      if (r.canceled || !r.filePath) return null;
      let file = path.resolve(r.filePath);
      if (ext && path.extname(file).toLowerCase() !== `.${ext.toLowerCase()}`) file += `.${ext}`;
      write(file, d, path.dirname(file));
      written.add(file);
      return file;
    },
    async copyFile(name, data) {
      const n = checkName(name);
      const d = checkData(data);
      const file = path.join(path.resolve(deps.temp()), CLIPBOARD_FOLDER, n);
      write(file, d, "the temp folder");
      try {
        await deps.putFile(file);
      } catch (e) {
        throw new DownloadsError(`Could not put ${n} on the clipboard (${detailOf(e)}). Try Copy again, or use Save and attach the file from Downloads.`);
      }
      return file;
    },
  };
}
