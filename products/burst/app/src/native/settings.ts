// SPDX-License-Identifier: AGPL-3.0-only
// B06: `settings.json` in Burst's user-data folder (Collide's src/native/settings.ts pattern): the view, lanes, scope
// and sidebar filters, read and written by the main process only. Every read and write is validated with zod; a
// missing or broken file means the defaults (never a crash). `fs` and `path` are passed in, so the tests use a temp
// folder; the IPC handlers check the sender is the app's own page (like src/native/ipc.ts).
import { z } from "zod";
import { FiltersSchema } from "../sidebar/filters";

export const FILE_NAME = "settings.json";

/** What is saved (browser: localStorage; Electron: settings.json). Unknown keys are dropped. */
export const SettingsSchema = z.object({
  version: z.literal(1),
  view: z.enum(["day", "week", "month"]),
  lanes: z.enum(["off", "agent", "device"]),
  scope: z.enum(["local", "shared"]),
  filters: FiltersSchema,
});
export type Settings = z.infer<typeof SettingsSchema>;

/** Parse saved settings; null when the value is not valid settings. */
export function parseSettings(value: unknown): Settings | null {
  const r = SettingsSchema.safeParse(value);
  return r.success ? r.data : null;
}

/** The parts of `node:fs` and `node:path` the settings use. */
export interface SettingsIo {
  fs: {
    existsSync(path: string): boolean;
    mkdirSync(path: string, options: { recursive: true }): unknown;
    readFileSync(path: string, encoding: "utf8"): string;
    writeFileSync(path: string, text: string): void;
    renameSync(from: string, to: string): void;
  };
  path: { join(...parts: string[]): string };
}

/** Read `dir/settings.json`; null when missing, unreadable or invalid. Never throws. */
export function loadSettings(dir: string, io: SettingsIo): Settings | null {
  const file = io.path.join(dir, FILE_NAME);
  try {
    if (!io.fs.existsSync(file)) return null;
    return parseSettings(JSON.parse(io.fs.readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

/** Validate and write `dir/settings.json` (via a temp file and rename). Returns false when invalid or not written. */
export function saveSettings(dir: string, io: SettingsIo, value: unknown): boolean {
  const s = parseSettings(value);
  if (!s) return false;
  const file = io.path.join(dir, FILE_NAME);
  const tmp = `${file}.tmp`;
  try {
    io.fs.mkdirSync(dir, { recursive: true });
    io.fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n");
    io.fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}
