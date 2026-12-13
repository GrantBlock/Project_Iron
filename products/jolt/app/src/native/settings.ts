// SPDX-License-Identifier: AGPL-3.0-only
// T1: Jolt's per-PC settings file: `settings.json` in Electron's user-data folder (%APPDATA%/Jolt/ on Windows).
// T1 has no fields yet: T9 adds the Netting address, the device enrolment code, the filter denylist and the clip limits
// (SPEC "Run brief"). Secrets are never written here. Nothing here imports Node or Electron: `fs` and `path` are passed
// in, so the tests run with a fake folder.

/** The settings in settings.json (T1: none yet; later tasks add fields with their defaults and checks). */
export type JoltSettings = Record<string, never>;

export const DEFAULT_SETTINGS: JoltSettings = {};
export const FILE_NAME = "settings.json";

/** Settings from anything (a parsed file, a value from the page): each bad or missing field gets its default.
 *  Unknown fields are dropped, so nothing the page sends reaches the file unchecked. */
export function readSettings(raw: unknown): JoltSettings {
  void raw;
  return { ...DEFAULT_SETTINGS };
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
