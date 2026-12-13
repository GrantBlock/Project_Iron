// SPDX-License-Identifier: AGPL-3.0-only
// T1: Jolt's per-PC settings file: `settings.json` in Electron's user-data folder (%APPDATA%/Jolt/ on Windows).
// T9: three fields, the Agent address and the clip limits (test/T9-CONTRACT.md section 4). Secrets (enrolment codes,
// tokens, device keys) are never written here: readSettings keeps exactly the three known fields, so any route that
// reaches the file is covered. The denylist is not here either (the Agent owns it). Nothing here imports Node or
// Electron: `fs` and `path` are passed in, so the tests run with a fake folder. The browser build keeps the same three
// fields in localStorage `jolt.settings`, read through the same readSettings.
import { DEFAULT_AGENT_ADDRESS, HISTORY, SIZE_MB, clampHistory, clampSizeMb, parseAgentAddress } from "../settings/clamp";

/** The settings in settings.json. */
export interface JoltSettings {
  /** `<host>:<port>` of the Agent on this PC, loopback only (A, ISSUES 2). */
  agentAddress: string;
  /** Clips kept per PC, 5 to 15. */
  historyMax: number;
  /** Clip size limit per PC in MB, 50 to 250. */
  maxMb: number;
}

export const DEFAULT_SETTINGS: Readonly<JoltSettings> = Object.freeze({ agentAddress: DEFAULT_AGENT_ADDRESS, historyMax: HISTORY.default, maxMb: SIZE_MB.default });
export const FILE_NAME = "settings.json";

const own = (o: object, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? (o as Record<string, unknown>)[k] : undefined);

/** Settings from anything (a parsed file, a value from the page): each field is taken when valid (numbers clamped), else
 *  its default. Every other key is dropped, so nothing the page sends reaches the file unchecked. */
export function readSettings(raw: unknown): JoltSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_SETTINGS };
  const address = own(raw, "agentAddress");
  const parsed = typeof address === "string" ? parseAgentAddress(address) : null;
  const history = own(raw, "historyMax");
  const mb = own(raw, "maxMb");
  return {
    agentAddress: parsed?.ok ? parsed.address : DEFAULT_SETTINGS.agentAddress,
    historyMax: typeof history === "number" ? clampHistory(history) : DEFAULT_SETTINGS.historyMax,
    maxMb: typeof mb === "number" ? clampSizeMb(mb) : DEFAULT_SETTINGS.maxMb,
  };
}

/** True when the clip limits of `s` are the defaults (T9: what decides, in Electron, whether limits are pushed at start). */
export const defaultLimits = (s: JoltSettings): boolean => s.historyMax === DEFAULT_SETTINGS.historyMax && s.maxMb === DEFAULT_SETTINGS.maxMb;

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
  get(): JoltSettings;
  save(value: unknown): JoltSettings;
}

/**
 * settings.json: a missing file is written with the defaults; a corrupt one is read as the defaults (and left as it is,
 * so nothing is lost until the next save). save() checks the value from the page and writes the whole file.
 */
export function createSettings(deps: SettingsDeps): SettingsStore {
  const file = () => deps.path.join(deps.userData(), FILE_NAME);
  const write = (s: JoltSettings) => {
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
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Jolt could not save its settings: they were not readable. Change a setting and save again.");
      const s = readSettings(value);
      try {
        write(s);
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new Error(`Jolt could not write ${FILE_NAME} (${why}). Check that the user-data folder can be written, then save again.`, { cause: e });
      }
      return s;
    },
  };
}
