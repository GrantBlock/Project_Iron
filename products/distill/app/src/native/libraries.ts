// SPDX-License-Identifier: AGPL-3.0-only
// Libraries kept in per-device settings (<userData>/libraries.json, ISSUES 7). Main process; fs passed in. T14 adds `rename`.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";

export interface Library { id: string; name: string; root: string; scope: "local" | "shared"; isObsidianVault: boolean }
export interface LibrariesDeps { fs: typeof import("node:fs"); settingsDir: string; makeId?: () => string }
export interface LibrariesApi {
  add(input: { name: string; root: string; scope: "local" | "shared" }): Promise<Library>;
  remove(id: string): Promise<void>;
  list(): Promise<Library[]>;
  /** T14: a new display name (trimmed, 1 to 80 characters); per device: only libraries.json changes (A). */
  rename(id: string, name: string): Promise<Library>;
}
export class LibraryError extends Error {
  code: "not-found" | "duplicate" | "invalid";
  constructor(code: "not-found" | "duplicate" | "invalid", message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

const library = z.object({ id: z.string().min(1), name: z.string().min(1), root: z.string().min(1), scope: z.enum(["local", "shared"]), isObsidianVault: z.boolean() }).strict();
const librariesFile = z.object({ version: z.literal(1), libraries: z.array(library) }).strict();
const addInput = z.object({ name: z.string().trim().min(1), root: z.string().min(1), scope: z.enum(["local", "shared"]) });

export function createLibraries(deps: LibrariesDeps): LibrariesApi {
  const { fs } = deps;
  const file = join(deps.settingsDir, "libraries.json");
  const makeId = deps.makeId ?? (() => randomUUID());
  const load = (): Library[] => {
    try {
      const r = librariesFile.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
      return r.success ? r.data.libraries : [];
    } catch {
      return [];
    }
  };
  const save = (libs: Library[]) => {
    fs.mkdirSync(deps.settingsDir, { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, libraries: libs }, null, 2) + "\n");
    fs.renameSync(tmp, file);
  };
  const isDir = (p: string) => {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  return {
    async add(input) {
      const r = addInput.safeParse(input);
      if (!r.success) throw new LibraryError("invalid");
      const { name, root, scope } = r.data;
      const libs = load();
      if (libs.some((l) => l.scope === scope && l.root === root)) throw new LibraryError("duplicate");
      let isObsidianVault = false;
      const id = makeId();
      if (scope === "local") {
        if (!isDir(root)) throw new LibraryError("not-found");
        isObsidianVault = isDir(join(root, ".obsidian"));
        const meta = join(root, ".distill", "library.json");
        if (!fs.existsSync(meta)) {
          fs.mkdirSync(join(root, ".distill"), { recursive: true });
          fs.writeFileSync(meta, JSON.stringify({ id, name }, null, 2) + "\n");
        }
      }
      const lib: Library = { id, name, root, scope, isObsidianVault };
      save([...libs, lib]);
      return lib;
    },
    async remove(id) {
      const libs = load();
      if (libs.some((l) => l.id === id)) save(libs.filter((l) => l.id !== id));
    },
    async list() {
      return load();
    },
    async rename(id, name) {
      const n = typeof name === "string" ? name.trim() : "";
      if (n.length < 1 || n.length > 80) throw new LibraryError("invalid");
      const libs = load();
      const i = libs.findIndex((l) => l.id === id);
      if (i < 0) throw new LibraryError("not-found");
      const next = { ...libs[i], name: n };
      save(libs.map((l, j) => (j === i ? next : l)));
      return next;
    },
  };
}
