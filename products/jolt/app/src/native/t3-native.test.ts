// SPDX-License-Identifier: AGPL-3.0-only
// T3 (Hrongar): the main process's explorer parts: explorer.json, files on disk (upload, pick, save), resolveConflict.
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Item } from "../contract";
import { ApiError, type SharedApi } from "../explorer/api";
import { createConflictAsker, createResolveConflict } from "./conflict";
import { createExplorerStore } from "./explorerStore";
import { createFilesBridge } from "./files";
import { agentUrlFromEnv, fakesEnabled } from "./shell";

const item = (p: string, version = 1): Item => ({
  id: p,
  scope: "shared",
  name: p.slice(p.lastIndexOf("/") + 1),
  kind: "file",
  mime: "text/plain",
  size: 1,
  sha256: "",
  path: p,
  sourceDevice: "dev-1",
  sourceApp: "jolt",
  createdAt: "2026-12-12T09:00:00.000Z",
  modifiedAt: "2026-12-12T09:00:00.000Z",
  version,
  trashed: false,
  tags: [],
  format: "plain",
});

function memoryFs() {
  const files = new Map<string, string>();
  return {
    files,
    existsSync: (p: string) => files.has(p),
    readFileSync: (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw new Error("ENOENT");
      return v;
    },
    writeFileSync: (p: string, d: string) => void files.set(p, d),
    mkdirSync: () => undefined,
    renameSync: (a: string, b: string) => {
      files.set(b, files.get(a)!);
      files.delete(a);
    },
  };
}

describe("JOLT_AGENT_URL", () => {
  it("is read unpackaged only, loopback http only, and then no fakes start", () => {
    expect(agentUrlFromEnv(false, { JOLT_AGENT_URL: "http://127.0.0.1:4000/" })).toBe("http://127.0.0.1:4000");
    expect(agentUrlFromEnv(true, { JOLT_AGENT_URL: "http://127.0.0.1:4000" })).toBeUndefined();
    expect(agentUrlFromEnv(false, { JOLT_AGENT_URL: "http://example.com:4000" })).toBeUndefined();
    expect(fakesEnabled(false, { JOLT_FAKES: "1", JOLT_AGENT_URL: "http://127.0.0.1:4000" })).toBe(false);
  });
});

describe("explorer.json", () => {
  it("writes the checked memory and reads it back; a corrupt file is an empty memory", () => {
    const fs = memoryFs();
    const store = createExplorerStore({ fs, path: path.posix, userData: () => "/ud" });
    expect(store.load()).toEqual({ pins: [], counts: {}, history: [] });
    expect(store.save({ pins: ["netting://shared/A", 3], counts: { "netting://shared/A": 2 }, history: ["netting://shared/A"], extra: "dropped" })).toEqual({
      pins: ["netting://shared/A"],
      counts: { "netting://shared/A": 2 },
      history: ["netting://shared/A"],
    });
    expect(JSON.parse(fs.files.get("/ud/explorer.json")!)).toEqual({ pins: ["netting://shared/A"], counts: { "netting://shared/A": 2 }, history: ["netting://shared/A"] });
    expect(store.load().pins).toEqual(["netting://shared/A"]);
    fs.files.set("/ud/explorer.json", "{not json");
    expect(store.load()).toEqual({ pins: [], counts: {}, history: [] });
  });
});

describe("files bridge", () => {
  const disk = new Map<string, Uint8Array>([
    ["/home/u/a.txt", new TextEncoder().encode("a\n")],
    ["/home/u/b.md", new TextEncoder().encode("b\n")],
  ]);
  const fs = {
    statSync: (p: string) => {
      if (p === "/home/u/dir") return { isFile: () => false, size: 0, mtimeMs: 0 };
      if (!disk.has(p)) throw new Error("ENOENT: no such file");
      return { isFile: () => true, size: disk.get(p)!.byteLength, mtimeMs: Date.parse("2026-12-13T08:00:00Z") };
    },
    readFileSync: (p: string) => disk.get(p)!,
    writeFileSync: (p: string, d: Uint8Array) => void disk.set(p, d),
  };
  const puts: [string, string, number | undefined][] = [];
  const api = {
    list: async () => [item("/S/b.md", 4)],
    put: async (p: string, b: Uint8Array, v?: number) => {
      puts.push([p, new TextDecoder().decode(b), v]);
      if (v === 4) throw new ApiError(409, "conflict", "changed", item(p, 5));
      return item(p);
    },
  } as unknown as SharedApi;

  it("upload reads each file, PUTs it, sends the listed version for a name that exists and reports failures", async () => {
    const f = createFilesBridge({ fs, path: path.posix, api, showOpen: async () => [], showSave: async () => null });
    const r = await f.upload({ paths: ["/home/u/a.txt", "/home/u/b.md", "/home/u/dir", "/home/u/missing"], folder: "/S" });
    expect(r.uploaded).toEqual(["/S/a.txt"]);
    expect(r.failed.map((x) => x.path)).toEqual(["/home/u/b.md", "/home/u/dir", "/home/u/missing"]);
    expect(r.failed[0]!.error).toMatch(/conflict/);
    expect(puts).toEqual([
      ["/S/a.txt", "a\n", undefined],
      ["/S/b.md", "b\n", 4],
    ]);
    await expect(f.upload({ paths: ["relative.txt"], folder: "/S" })).rejects.toThrow(/absolute/);
    await expect(f.upload({ paths: ["/home/u/a.txt"], folder: "../x" })).rejects.toThrow(/Shared path/);
    await expect(f.upload({ paths: [], folder: "/S" })).rejects.toThrow(/between 1 and/);
  });

  it("pick uses the dialog, or once the e2e pick; save writes only where the user chose", async () => {
    let saved: string | null = "/home/u/out.txt";
    const f = createFilesBridge({ fs, path: path.posix, api, showOpen: async () => ["/home/u/a.txt"], showSave: async () => saved });
    expect((await f.pick()).map((p) => [p.name, p.size, p.modifiedAt])).toEqual([["a.txt", 2, "2026-12-13T08:00:00.000Z"]]);
    f.setNextPick(["/home/u/b.md"]);
    expect((await f.pick()).map((p) => p.name)).toEqual(["b.md"]);
    expect((await f.pick()).map((p) => p.name)).toEqual(["a.txt"]);
    expect(() => f.setNextPick(["x"])).toThrow(/absolute/);
    expect(await f.save({ name: "out.txt", bytes: new Uint8Array([1]) })).toBe(true);
    expect(disk.get("/home/u/out.txt")).toEqual(new Uint8Array([1]));
    saved = null;
    expect(await f.save({ name: "out.txt", bytes: new Uint8Array([2]) })).toBe(false);
    await expect(f.save({ name: "../x", bytes: new Uint8Array() })).rejects.toThrow(/file name/);
  });
});

describe("resolveConflict", () => {
  const b64 = (s: string) => btoa(s);
  const request = {
    path: "/d/note.md",
    baseRev: 1,
    mine: { name: "note.md", size: 5, modifiedAt: "2026-12-13T08:00:00.000Z", sourceDevice: "pc-1", sourceApp: "jolt", contentBase64: b64("mine\n") },
    theirs: { name: "note.md", size: 7, modifiedAt: "2026-12-13T07:00:00.000Z", sourceDevice: "pc-2", sourceApp: "claude-code" },
  };

  function setup() {
    const writes: string[] = [];
    const api = {
      read: async () => new TextEncoder().encode("theirs\n"),
      stat: async (p: string) => item(p, 2),
      list: async () => [item("/d/note.md", 2)],
      put: async (p: string, b: Uint8Array, v?: number) => (writes.push(`put ${p} ${new TextDecoder().decode(b).trim()} ${v ?? "-"}`), item(p)),
      trash: async (p: string) => (writes.push(`trash ${p}`), { id: "t1", item: item(p) }),
    } as unknown as SharedApi;
    const shown: unknown[] = [];
    const asker = createConflictAsker((id, view) => (shown.push([id, view]), true));
    const resolve = createResolveConflict({ api, ask: asker.ask });
    return { writes, shown, asker, resolve };
  }

  it("shows the request's data, waits for the choice, performs it and resolves with it", async () => {
    const t = setup();
    const p = t.resolve(request);
    await new Promise((r) => setTimeout(r, 0));
    const [id, view] = t.shown[0] as [string, { mine: { from: string; text: string }; theirs: { from: string; text: string }; merge: { ok: boolean } }];
    expect(view.mine.from).toBe("pc-1 · Jolt");
    expect(view.theirs.from).toBe("pc-2 · Claude Code");
    expect(view.theirs.text).toBe("theirs\n");
    expect(view.merge.ok).toBe(true);
    expect(await t.asker.answer(id, "copy")).toBeUndefined();
    expect(await p).toBe("copy");
    expect(t.writes).toEqual(["put /d/note (pc-1).md mine -"]);
  });

  it("Overwrite trashes the other version first; Cancel writes nothing; bad input is refused", async () => {
    const t = setup();
    const p = t.resolve(request);
    await new Promise((r) => setTimeout(r, 0));
    await t.asker.answer((t.shown[0] as [string])[0], "overwrite");
    expect(await p).toBe("overwrite");
    expect(t.writes).toEqual(["trash /d/note.md", "put /d/note.md mine -"]);

    const u = setup();
    const q = u.resolve(request);
    await new Promise((r) => setTimeout(r, 0));
    await u.asker.answer((u.shown[0] as [string])[0], "cancel");
    expect(await q).toBe("cancel");
    expect(u.writes).toEqual([]);
    await expect(u.asker.answer("nope", "copy")).rejects.toThrow(/No conflict/);
    await expect(u.resolve({ ...request, path: "../etc" })).rejects.toThrow();
    await expect(u.resolve({ ...request, mine: { ...request.mine, sourceApp: "evil" } })).rejects.toThrow();
  });
});
