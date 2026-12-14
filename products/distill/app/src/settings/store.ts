// SPDX-License-Identifier: AGPL-3.0-only
// T14: the settings store (main process; fs and the credential store are passed in). test/T14-CONTRACT.md "The settings store" and
// "One Save, all-or-nothing (as Jolt T9) (A)": `<settingsDir>/settings.json` holds exactly the `Settings` (pretty JSON); the Claude key
// goes to the OS credential store and nowhere else; a bad file is moved aside (`settings.bad.json`, then `-2`, `-3` …) and the
// defaults are used with a one-time notice. A Save validates everything first, then changes the key, then writes the file; if the
// file write fails the key is put back, so the end state is all of it or none of it. No message ever carries a key.
// Review r1 must-fix 1 (A): a load that did not read the real file (a read error other than ENOENT, or a bad file that could not be
// moved aside) leaves the store read-only: every Save is refused (READ_ONLY_SAVE) and touches nothing, until a load reads the file.
// Not crash-proof (review r1 nit 1): a crash after the key step and before the rename leaves the new key with the old file; the
// temp file is fsynced before the rename, so the file itself is always the old one or the new one, never a half one.
import { join } from "node:path";
import { CLAUDE_ACCOUNT, READ_ONLY_SAVE, READ_ONLY_TAIL, SETTINGS_FILE, copySettings, defaultSettings, parseSettings, type Settings, type SettingsError } from "./schema";

export interface CredentialStore {
  get(account: string): Promise<string | null>;
  set(account: string, secret: string): Promise<void>;
  delete(account: string): Promise<void>;
}
export interface SettingsLoad { settings: Settings; notice: string | null; claudeKeySet: boolean }
/** `claudeKey`: undefined / absent = keep the stored key, a string = set it, null = remove it. */
export interface SaveInput { settings: Settings; claudeKey?: string | null }
export type SaveResult = { ok: true; settings: Settings; claudeKeySet: boolean } | { ok: false; errors: SettingsError[] };
export interface SettingsStore { load(): Promise<SettingsLoad>; save(input: SaveInput): Promise<SaveResult> }

export const KEY_MAX = 512;
/** The key rule (A): 1 to 512 characters, no white space. */
export const isValidKey = (k: unknown): k is string => typeof k === "string" && k.length >= 1 && k.length <= KEY_MAX && !/\s/.test(k);

const codeOf = (e: unknown): string => {
  const c = (e as NodeJS.ErrnoException | null)?.code;
  return typeof c === "string" && /^[A-Z0-9_]{1,32}$/.test(c) ? c : "error";
};

export function createSettingsStore(deps: { fs: typeof import("node:fs"); settingsDir: string; credentials: CredentialStore | null }): SettingsStore {
  const { fs, settingsDir, credentials } = deps;
  const file = join(settingsDir, SETTINGS_FILE);
  let seq = 0;
  /** True after a load that did not read the real file; the next load that reads it clears it. */
  let readOnly = false;
  let chain: Promise<unknown> = Promise.resolve();
  /** Loads and saves run one at a time, in the order asked. */
  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const run = chain.then(step, step);
    chain = run.catch(() => undefined);
    return run;
  };

  const keySet = async (): Promise<boolean> => {
    if (!credentials) return false;
    try {
      return (await credentials.get(CLAUDE_ACCOUNT)) !== null;
    } catch {
      return false;
    }
  };

  /** The first free name for a kept bad file: settings.bad.json, settings.bad-2.json, … */
  const badName = (): string => {
    for (let n = 1; ; n++) {
      const name = n === 1 ? "settings.bad.json" : `settings.bad-${n}.json`;
      if (!fs.existsSync(join(settingsDir, name))) return name;
    }
  };

  /** `read`: false when the real file was neither read nor kept aside (the store is then read-only). */
  const readSettings = (): { settings: Settings; notice: string | null; read: boolean } => {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (e) {
      if (codeOf(e) === "ENOENT") return { settings: copySettings(defaultSettings), notice: null, read: true };
      return { settings: copySettings(defaultSettings), notice: `Settings could not be read (${codeOf(e)}), so the defaults are shown and ${READ_ONLY_TAIL}`, read: false };
    }
    let raw: unknown;
    let good: boolean;
    try {
      raw = JSON.parse(text);
      good = true;
    } catch {
      good = false;
    }
    const parsed = good ? parseSettings(raw) : null;
    if (parsed?.ok) return { settings: parsed.settings, notice: null, read: true };
    const name = badName();
    try {
      fs.renameSync(file, join(settingsDir, name));
    } catch (e) {
      return { settings: copySettings(defaultSettings), notice: `Settings could not be read, so the defaults are shown. The damaged file could not be kept as ${name} (${codeOf(e)}), so ${READ_ONLY_TAIL}`, read: false };
    }
    return { settings: copySettings(defaultSettings), notice: `Settings could not be read, so the defaults are used. The damaged file was kept as ${name}.`, read: true };
  };

  /** Review r1 nit 2: temp files a hard kill of an earlier run left behind (never this run's own). */
  const cleanStaleTemps = () => {
    try {
      for (const n of fs.readdirSync(settingsDir)) {
        const m = /^\.settings-(\d+)-\d+\.tmp$/.exec(n);
        if (m && Number(m[1]) !== process.pid) fs.rmSync(join(settingsDir, n), { force: true });
      }
    } catch {
      /* no folder yet, or not listable: nothing to clean */
    }
  };

  const writeSettings = (s: Settings) => {
    fs.mkdirSync(settingsDir, { recursive: true });
    const tmp = join(settingsDir, `.settings-${process.pid}-${++seq}.tmp`);
    try {
      const fd = fs.openSync(tmp, "w");
      try {
        fs.writeSync(fd, JSON.stringify(s, null, 2) + "\n", null, "utf8");
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* nothing was written */
      }
      throw e;
    }
  };

  return {
    load: () =>
      inTurn(async () => {
        const r = readSettings();
        readOnly = !r.read;
        if (r.read) cleanStaleTemps();
        return { settings: r.settings, notice: r.notice, claudeKeySet: await keySet() };
      }),

    save: (input) =>
      inTurn(async (): Promise<SaveResult> => {
        // 0. Read-only (must-fix 1): the real file was not read, so a Save would write over it with what the page was shown.
        if (readOnly) return { ok: false, errors: [{ field: "settings", message: READ_ONLY_SAVE }] };
        // 1. Validate everything first: nothing is written while any of it is wrong.
        const errors: SettingsError[] = [];
        const parsed = parseSettings(input?.settings);
        if (!parsed.ok) errors.push(...parsed.errors);
        const key = input?.claudeKey;
        if (key !== undefined && key !== null) {
          if (!isValidKey(key)) errors.push({ field: "claudeKey", message: `The key must be 1 to ${KEY_MAX} characters with no spaces or line breaks.` });
          else if (!credentials) errors.push({ field: "claudeKey", message: "This computer has no OS credential store, so a key cannot be kept. Nothing was saved." });
        }
        if (!parsed.ok || errors.length) return { ok: false, errors };
        const settings = parsed.settings;

        // 2. The key change, remembering the old key so a failed file write can put it back. An old key that cannot be read (a blob
        //    that no longer decrypts, a damaged store; should-fix 3) counts as none: it can never be used, so it must not block a
        //    replace or a remove, and a remove always asks the store to delete.
        let before: string | null = null;
        let changed = false;
        if (credentials && key !== undefined) {
          try {
            before = await credentials.get(CLAUDE_ACCOUNT).catch(() => null);
            if (key === null) await credentials.delete(CLAUDE_ACCOUNT);
            else await credentials.set(CLAUDE_ACCOUNT, key);
            changed = true;
          } catch {
            return { ok: false, errors: [{ field: "claudeKey", message: "The OS credential store refused the key. Nothing was saved." }] };
          }
        }

        // 3. The file. If it fails, the key goes back to what it was.
        try {
          writeSettings(settings);
        } catch (e) {
          if (changed && credentials) {
            try {
              if (before === null) await credentials.delete(CLAUDE_ACCOUNT);
              else await credentials.set(CLAUDE_ACCOUNT, before);
            } catch {
              return { ok: false, errors: [{ field: "settings", message: `Settings could not be written (${codeOf(e)}), and the earlier key could not be put back. Check the key and save again.` }] };
            }
          }
          return { ok: false, errors: [{ field: "settings", message: `Settings could not be written (${codeOf(e)}). Nothing was saved.` }] };
        }
        const claudeKeySet = key === undefined ? await keySet() : key !== null;
        return { ok: true, settings: copySettings(settings), claudeKeySet };
      }),
  };
}
