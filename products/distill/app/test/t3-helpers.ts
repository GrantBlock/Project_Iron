// SPDX-License-Identifier: AGPL-3.0-only
// Test helper for the T3 tests (Lydia). Not a test file. Contract: test/T3-CONTRACT.md.
import * as nodeFs from "node:fs";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vaultDir } from "./t2-helpers";
import { createLocalStore } from "../src/store";
import { createSharedStore } from "../src/store";
import type { Store } from "../src/store";
import { startFakeNetting, type FakeNetting } from "./fake-netting";

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
export const dec = (b: Uint8Array): string => new TextDecoder().decode(b);
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const FIXED_NOW = new Date("2026-12-13T09:00:00Z");

const tmps: string[] = [];
export const tmpDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), "distill-t3-"));
  tmps.push(d);
  return d;
};
export const cleanTmps = (): void => {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
};

/** The T2 invented vault (with its .obsidian/) copied to a temp dir. */
export function copyVault(): string {
  const dest = join(tmpDir(), "vault");
  cpSync(vaultDir, dest, { recursive: true });
  return dest;
}

/** One hash over every file under `dir` (relative path + bytes), sorted. Empty string if the folder is absent. */
export function treeHash(dir: string): string {
  const h = createHash("sha256");
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        h.update(`D:${r}\n`);
        walk(p, r);
      } else h.update(`F:${r}\n`).update(readFileSync(p));
    }
  };
  try {
    walk(dir, "");
  } catch {
    return "";
  }
  return h.digest("hex");
}

export interface Harness {
  kind: "local" | "shared";
  store: Store;
  /** Put a file in the library behind the store's back (another program / another PC). Creates folders. */
  seed(path: string, content: string | Uint8Array): void;
  /** Library-relative paths of every file now in the library, including `.distill/`, sorted. */
  files(): string[];
  fake?: FakeNetting;
  dir?: string;
  close(): Promise<void>;
}

const LIB_ROOT = "Shared/Plant"; // invented host path

export async function makeHarness(kind: "local" | "shared"): Promise<Harness> {
  if (kind === "local") {
    const dir = join(tmpDir(), "Local Notes");
    nodeFs.mkdirSync(dir, { recursive: true });
    const store = createLocalStore({ library: { id: "lib-local", root: dir }, fs: nodeFs, now: () => FIXED_NOW, debounceMs: 50 });
    const files = (): string[] => {
      const out: string[] = [];
      const walk = (d: string, rel: string) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) walk(join(d, e.name), r);
          else out.push(r);
        }
      };
      walk(dir, "");
      return out.filter((f) => !f.startsWith(".distill/library.json")).sort();
    };
    return {
      kind,
      store,
      dir,
      files,
      seed(path, content) {
        const full = join(dir, path);
        nodeFs.mkdirSync(join(full, ".."), { recursive: true });
        nodeFs.writeFileSync(full, content);
      },
      close: async () => {
        await store.close();
      },
    };
  }
  const fake = await startFakeNetting();
  const store = createSharedStore({
    library: { id: "lib-shared", root: LIB_ROOT },
    baseUrl: fake.url,
    credentials: { get: async () => fake.token },
    now: () => FIXED_NOW,
  });
  return {
    kind,
    store,
    fake,
    files: () => fake.list(LIB_ROOT + "/").map((p) => p.slice(LIB_ROOT.length + 1)).sort(),
    seed: (path, content) => void fake.seed(`${LIB_ROOT}/${path}`, content),
    close: async () => {
      await store.close();
      await fake.stop();
    },
  };
}
