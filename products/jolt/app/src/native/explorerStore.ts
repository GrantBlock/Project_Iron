// SPDX-License-Identifier: AGPL-3.0-only
// T3: the explorer's memory (pins, open counts, history; src/explorer/frequent.ts) in `explorer.json` in the user-data
// folder (test/T3-CONTRACT.md section 3, A). The page sends it after each change (debounced well under 1 s) and the main
// process writes it at once; anything read back goes through parseMemory. `fs` and `path` are passed in.
import { emptyMemory, parseMemory, type ExplorerMemory } from "../explorer/frequent";
import type { SettingsFs } from "./settings";

export const EXPLORER_FILE = "explorer.json";

export interface ExplorerStoreDeps {
  fs: SettingsFs & { renameSync?(from: string, to: string): void };
  path: { join(...parts: string[]): string };
  userData: () => string;
}

export interface ExplorerStore {
  load(): ExplorerMemory;
  save(value: unknown): ExplorerMemory;
}

export function createExplorerStore(deps: ExplorerStoreDeps): ExplorerStore {
  const file = () => deps.path.join(deps.userData(), EXPLORER_FILE);
  return {
    load() {
      try {
        if (!deps.fs.existsSync(file())) return emptyMemory();
        return parseMemory(JSON.parse(deps.fs.readFileSync(file(), "utf8")));
      } catch {
        return emptyMemory();
      }
    },
    save(value) {
      const m = parseMemory(value);
      try {
        deps.fs.mkdirSync(deps.userData(), { recursive: true });
        const text = `${JSON.stringify(m)}\n`;
        if (deps.fs.renameSync) {
          const tmp = `${file()}.tmp`;
          deps.fs.writeFileSync(tmp, text, "utf8");
          deps.fs.renameSync(tmp, file());
        } else deps.fs.writeFileSync(file(), text, "utf8");
      } catch (e) {
        throw new Error(`Jolt could not write ${EXPLORER_FILE} (${e instanceof Error ? e.message : String(e)}). Check that the user-data folder can be written.`, { cause: e });
      }
      return m;
    },
  };
}
