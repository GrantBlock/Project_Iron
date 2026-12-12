// T4: Settings → Collide folders. The list lives in its own file in Shatter's user-data folder,
// `collide-folders.json` ({ "folders": [...] }) (A: beside settings.json, so settings.json keeps its T1/T2 shape).
// An empty or missing list means Collide's own save folder: read from Collide's settings file when it names one
// (A: a "markupsFolder" / "saveFolder" / "saveLocation" string in <appData>/Collide/settings.json), else
// Documents/Collide/Markups (ISSUES 1). Collide's files are only ever read.

export const COLLIDE_FOLDERS_FILE = "collide-folders.json";
/** Collide's settings keys that may name its save folder (A). */
const COLLIDE_FOLDER_KEYS = ["markupsFolder", "saveFolder", "saveLocation"] as const;
/** The most folders kept (A). */
export const MAX_FOLDERS = 16;

export interface CollideFoldersDeps {
  fs: {
    existsSync(p: string): boolean;
    readFileSync(p: string, encoding: "utf8"): string;
    writeFileSync(p: string, data: string, encoding: "utf8"): void;
    mkdirSync(p: string, o: { recursive: true }): unknown;
  };
  path: { join(...parts: string[]): string; resolve(...parts: string[]): string; isAbsolute(p: string): boolean };
  userData: () => string;
  /** app.getPath("documents") */
  documents: () => string;
  /** app.getPath("appData"): Collide's user-data folder is <appData>/Collide. */
  appData: () => string;
}

export interface CollideFoldersState {
  /** The folders watched (the default when none are set). */
  folders: string[];
  /** The folders the user set ([] = the default). */
  custom: string[];
  /** Collide's own save folder. */
  defaultFolder: string;
  /** defaultFolder was read from Collide's settings (Settings shows it filled in); false: Documents/Collide/Markups. */
  defaultFound: boolean;
}

/** The save folder Collide's settings file names, or null when it names none (or cannot be read). */
export function collideSettingsFolder(deps: Pick<CollideFoldersDeps, "fs" | "path" | "appData">): string | null {
  try {
    const file = deps.path.join(deps.appData(), "Collide", "settings.json");
    if (deps.fs.existsSync(file)) {
      const v = JSON.parse(deps.fs.readFileSync(file, "utf8")) as Record<string, unknown>;
      for (const k of COLLIDE_FOLDER_KEYS) {
        const f = v?.[k];
        if (typeof f === "string" && f.trim() && deps.path.isAbsolute(f.trim())) return deps.path.resolve(f.trim());
      }
    }
  } catch {
    /* unreadable: none */
  }
  return null;
}

/** Collide's own save folder: its settings file's folder when it names one, else Documents/Collide/Markups. */
export function collideFolderDefault(deps: Pick<CollideFoldersDeps, "fs" | "path" | "documents" | "appData">): string {
  return collideSettingsFolder(deps) ?? deps.path.join(deps.documents(), "Collide", "Markups");
}

/** A folder list from anything: absolute paths only, trimmed, no repeats. */
export function cleanFolders(value: unknown, path: CollideFoldersDeps["path"]): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (!t || t.length > 1024 || !path.isAbsolute(t)) continue;
    const r = path.resolve(t);
    if (!out.includes(r)) out.push(r);
  }
  return out.slice(0, MAX_FOLDERS);
}

export function readFolderList(deps: CollideFoldersDeps): CollideFoldersState {
  const found = collideSettingsFolder(deps);
  const defaultFolder = found ?? collideFolderDefault(deps);
  let custom: string[] = [];
  try {
    const file = deps.path.join(deps.userData(), COLLIDE_FOLDERS_FILE);
    if (deps.fs.existsSync(file)) custom = cleanFolders((JSON.parse(deps.fs.readFileSync(file, "utf8")) as { folders?: unknown })?.folders, deps.path);
  } catch {
    custom = [];
  }
  return { folders: custom.length ? custom : [defaultFolder], custom, defaultFolder, defaultFound: found !== null };
}

/** Save the list (checked here: it comes from the page). A relative path is refused with the fix. */
export function writeFolderList(deps: CollideFoldersDeps, value: unknown): CollideFoldersState {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new Error("Shatter could not read the folder list. Change it and save again.");
  const relative = (value as string[]).map((v) => v.trim()).filter((v) => v && !deps.path.isAbsolute(v));
  if (relative.length) throw new Error(`A watched folder must be a full path (${relative[0]}). Choose it with Choose folder.`);
  const custom = cleanFolders(value, deps.path);
  deps.fs.mkdirSync(deps.userData(), { recursive: true });
  deps.fs.writeFileSync(deps.path.join(deps.userData(), COLLIDE_FOLDERS_FILE), `${JSON.stringify({ folders: custom }, null, 2)}\n`, "utf8");
  return readFolderList(deps);
}
