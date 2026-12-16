// T1: Shatter's per-PC settings (SPEC.md "Per-PC data"): `settings.json` in Electron's user-data folder
// (%APPDATA%/Shatter/ on Windows). T1 has the mode (Shatter host / Connected PC, the snip tool's Server / Connected
// renamed), the host port (D5: 3600) and the host address; T2 adds the save location. Later tasks add fields (clip count, storage limit, ...).
// Nothing here imports Node or Electron: `fs` and `path` are passed in, so the tests run with a temp folder.
// The renderer uses the same defaults and checks (src/shell/prefs.ts imports them).
import { checkHeadscaleUrl } from "./headscale";

/** The Shatter host port (D5), separate from the snip tool's 3500. */
export const DEFAULT_PORT = 3600;
export const MODES = ["host", "connected"] as const;
/** "host": this PC is the Shatter host; "connected": a Connected PC that talks to the host. */
export type Mode = (typeof MODES)[number];

export interface ShatterSettings {
  mode: Mode;
  /** The Shatter host's port, 1-65535. */
  port: number;
  /** The host's address, for a Connected PC ("" = not set). */
  host: string;
  /** T2: the Shatter host's save location, the folder that holds one folder per session (D19).
   *  "" = the default <home>/Shatter/sessions (A). */
  saveLocation: string;
  /** S1: the Headscale server (D17), passed to the Tailscale client as `up --login-server <url>`; "" = not set
   *  (the client's current server). Only a value checkHeadscaleUrl accepts is kept. */
  headscaleUrl: string;
}

/** What a caller may pass to be saved: headscaleUrl may be missing (an older page or file; it reads as ""). */
export type SettingsInput = Omit<ShatterSettings, "headscaleUrl"> & { headscaleUrl?: string };

export const DEFAULT_SETTINGS: ShatterSettings = { mode: "host", port: DEFAULT_PORT, host: "", saveLocation: "", headscaleUrl: "" };
export const FILE_NAME = "settings.json";

/** A port as a whole number 1-65535 (a number or digits), or null. */
export function validPort(v: unknown): number | null {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

/** S1: a Headscale server the check accepts (trimmed), else "" (a bad or missing value never reaches the CLI). */
function headscaleOf(v: unknown): string {
  if (typeof v !== "string") return DEFAULT_SETTINGS.headscaleUrl;
  const c = checkHeadscaleUrl(v);
  return c.ok ? c.value : DEFAULT_SETTINGS.headscaleUrl;
}

/** Settings from anything (a parsed file, a value from the page): each bad or missing field gets its default. */
export function readSettings(raw: unknown): ShatterSettings {
  const d = DEFAULT_SETTINGS;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...d };
  const r = raw as Partial<Record<keyof ShatterSettings, unknown>>;
  return {
    mode: (MODES as readonly unknown[]).includes(r.mode) ? (r.mode as Mode) : d.mode,
    port: validPort(r.port) ?? d.port,
    host: typeof r.host === "string" ? r.host.trim().slice(0, 255) : d.host,
    saveLocation: typeof r.saveLocation === "string" ? r.saveLocation.trim().slice(0, 1024) : d.saveLocation,
    headscaleUrl: headscaleOf(r.headscaleUrl),
  };
}

/** The part of `node:fs` the settings file needs. */
export interface SettingsFs {
  existsSync(p: string): boolean;
  readFileSync(p: string, encoding: "utf8"): string;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  mkdirSync(p: string, options: { recursive: true }): unknown;
}

export interface SettingsDeps {
  fs: SettingsFs;
  path: { join(...parts: string[]): string };
  /** Electron's user-data folder (app.getPath("userData")). */
  userData: () => string;
}

export interface SettingsStore {
  get(): ShatterSettings;
  save(value: unknown): ShatterSettings;
}

/**
 * settings.json: a missing file is written with the defaults; a corrupt one is read as the defaults (and left as it is,
 * so nothing is lost until the next save). save() checks the value from the page and writes the whole file.
 */
export function createSettings(deps: SettingsDeps): SettingsStore {
  const file = () => deps.path.join(deps.userData(), FILE_NAME);
  const write = (s: ShatterSettings) => {
    deps.fs.mkdirSync(deps.userData(), { recursive: true });
    deps.fs.writeFileSync(file(), `${JSON.stringify(s, null, 2)}\n`, "utf8");
  };
  return {
    get() {
      if (!deps.fs.existsSync(file())) {
        const d = { ...DEFAULT_SETTINGS };
        try {
          write(d);
        } catch {
          /* a read-only folder: the defaults still apply this session */
        }
        return d;
      }
      try {
        return readSettings(JSON.parse(deps.fs.readFileSync(file(), "utf8")));
      } catch {
        return { ...DEFAULT_SETTINGS };
      }
    },
    save(value) {
      if (!value || typeof value !== "object") throw new Error("Shatter could not save its settings: they were not readable. Change a setting and save again.");
      const s = readSettings(value);
      let failure: unknown = null;
      try {
        write(s);
      } catch (e) {
        failure = e ?? "unknown error";
      }
      if (failure !== null) {
        const why = failure instanceof Error ? failure.message : String(failure);
        throw new Error(`Shatter could not write ${FILE_NAME} (${why}). Check that the user-data folder can be written, then save again.`);
      }
      return s;
    },
  };
}
