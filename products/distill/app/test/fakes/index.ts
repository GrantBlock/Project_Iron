// SPDX-License-Identifier: AGPL-3.0-only
// T15: the demo flavour's sample data (ISSUES 105), bundled by vite.electron.config.ts to dist-electron/fakes.cjs, which only the demo package keeps
// and electron/main.cjs requires only behind the demo gate (src/native/demo.ts). A fake Netting host on 127.0.0.1 with an invented Shared library,
// and an invented Local library in a folder of the demo's own settings. Invented names and text only (A).
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { startFakeNetting } from "../fake-netting";

export const DEMO_SHARED_ROOT = "Shared/Demo plant";
const SHARED_NOTES: Record<string, string> = {
  "Welcome.md": "# Welcome\n\nThis is invented demo data in a Shared library. See [[Line 1 jams]].\n",
  "Line 1 jams.md": "# Line 1 jams\n\nThe guide steps in at roller 14. #jams\n\n- [ ] Add a two inch lead-in\n",
};
const LOCAL_NOTES: Record<string, string> = {
  "Scratch.md": "# Scratch\n\nInvented demo data in a Local library: it stays on this PC.\n",
  "Ideas.md": "# Ideas\n\n- Try a softer belt\n- Ask about the merge\n",
};

export interface DemoFakes {
  netting: { url: string; token: string };
  libraries: { id: string; name: string; root: string; scope: "local" | "shared"; isObsidianVault: boolean }[];
  stop(): Promise<void>;
}

/** Starts the fake host with the sample Shared notes and writes the sample Local notes under `dir` (once). */
export async function startDemoFakes(dir: string): Promise<DemoFakes> {
  const host = await startFakeNetting();
  for (const [p, t] of Object.entries(SHARED_NOTES)) host.seed(`${DEMO_SHARED_ROOT}/${p}`, t);
  const localRoot = join(dir, "Demo notes");
  mkdirSync(localRoot, { recursive: true });
  for (const [p, t] of Object.entries(LOCAL_NOTES)) if (!existsSync(join(localRoot, p))) writeFileSync(join(localRoot, p), t);
  return {
    netting: { url: host.url, token: host.token },
    libraries: [
      { id: "demo-shared", name: "Demo plant", root: DEMO_SHARED_ROOT, scope: "shared", isObsidianVault: false },
      { id: "demo-local", name: "Demo notes", root: localRoot, scope: "local", isObsidianVault: false },
    ],
    stop: () => host.stop(),
  };
}
