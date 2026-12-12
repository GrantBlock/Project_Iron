// T1: Frag's per-PC settings (SPEC.md "Per-PC data"): `settings.json` in Electron's user-data folder
// (%APPDATA%/Frag/ on Windows). T1 has the mode (Frag host / Connected PC, the snip tool's Server / Connected
// renamed), the host port (D5: 3700) and the host address; T4 adds the Netting host and the Claude Code path. Later tasks add fields (clip count, storage limit, ...).
// Nothing here imports Node or Electron: `fs` and `path` are passed in, so the tests run with a temp folder.
// The renderer uses the same defaults and checks (src/shell/prefs.ts imports them).

import { DEFAULT_RETENTION_DAYS, validRetentionDays } from "./retention";

/** The Frag host port (D5), separate from the snip tool's 3500. */
export const DEFAULT_PORT = 3700;
export const MODES = ["host", "connected"] as const;
/** "host": this PC is the Frag host; "connected": a Connected PC that talks to the host. */
export type Mode = (typeof MODES)[number];

export interface FragSettings {
  mode: Mode;
  /** The Frag host's port, 1-65535. */
  port: number;
  /** The host's address, for a Connected PC ("" = not set). */
  host: string;
  /** T4: the Netting core host (SPEC "Engine"; "" = none, so Netting is skipped). */
  nettingHost: string;
  /** T4: the Claude Code program ("" = `claude` on PATH). */
  claudePath: string;
  /** T9: Local shots older than this many days (1-365) are deleted unless pinned (D6). */
  retentionDays: number;
}

/** T9: what the page saves: without `retentionDays` the saved value is kept (a save that does not touch Keep shots). */
export type SettingsInput = Omit<FragSettings, "retentionDays"> & { retentionDays?: number };

export const DEFAULT_SETTINGS: FragSettings = { mode: "host", port: DEFAULT_PORT, host: "", nettingHost: "", claudePath: "", retentionDays: DEFAULT_RETENTION_DAYS };
export const FILE_NAME = "settings.json";

/** A port as a whole number 1-65535 (a number or digits), or null. */
export function validPort(v: unknown): number | null {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

/** A text field: trimmed, at most 255 characters; anything else is the default. */
const text = (v: unknown, fallback: string): string => (typeof v === "string" ? v.trim().slice(0, 255) : fallback);

/** Settings from anything (a parsed file, a value from the page): each bad or missing field gets its default. */
export function readSettings(raw: unknown): FragSettings {
  const d = DEFAULT_SETTINGS;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...d };
  const r = raw as Partial<Record<keyof FragSettings, unknown>>;
  return {
    mode: (MODES as readonly unknown[]).includes(r.mode) ? (r.mode as Mode) : d.mode,
    port: validPort(r.port) ?? d.port,
    host: text(r.host, d.host),
    nettingHost: text(r.nettingHost, d.nettingHost),
    claudePath: text(r.claudePath, d.claudePath),
    retentionDays: validRetentionDays(r.retentionDays) ?? d.retentionDays,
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
  get(): FragSettings;
  save(value: unknown): FragSettings;
}

/**
 * settings.json: a missing file is written with the defaults; a corrupt one is read as the defaults (and left as it is,
 * so nothing is lost until the next save). save() checks the value from the page and writes the whole file.
 */
export function createSettings(deps: SettingsDeps): SettingsStore {
  const file = () => deps.path.join(deps.userData(), FILE_NAME);
  const write = (s: FragSettings) => {
    deps.fs.mkdirSync(deps.userData(), { recursive: true });
    deps.fs.writeFileSync(file(), `${JSON.stringify(s, null, 2)}\n`, "utf8");
  };
  const store: SettingsStore = {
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
      if (!value || typeof value !== "object") throw new Error("Frag could not save its settings: they were not readable. Change a setting and save again.");
      const s = readSettings(value);
      // T9: a save without retentionDays, or with an invalid one, keeps the one in settings.json (7 when none; ISSUES 19, 21).
      const r = (value as Record<string, unknown>).retentionDays;
      if (!("retentionDays" in value) || validRetentionDays(r) === null) s.retentionDays = store.get().retentionDays;
      let failure: unknown = null;
      try {
        write(s);
      } catch (e) {
        failure = e ?? "unknown error";
      }
      if (failure !== null) {
        const why = failure instanceof Error ? failure.message : String(failure);
        throw new Error(`Frag could not write ${FILE_NAME} (${why}). Check that the user-data folder can be written, then save again.`);
      }
      return s;
    },
  };
  return store;
}
