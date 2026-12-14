// SPDX-License-Identifier: AGPL-3.0-only
// T3 (Hrongar): unit tests of the explorer's helpers (paths, format, the bridge checks, the conflict actions).
// The acceptance tests are Lydia's (history/frequent/merge .test.ts, e2e/, e2e-electron/, reference/specs/).
import { describe, expect, it } from "vitest";
import type { Item } from "../contract";
import { ApiError, checkSharedCall, createHttpApi, ipcApi, runSharedCall, type SharedApi } from "./api";
import { copyName, itemFrom, sizeText, sortItems, typeLabel } from "./format";
import { ancestors, fromActive, isSharedPath, nameProblem, parentOf, parseDestination, toActive, under } from "./paths";
import { conflictView, performChoice } from "./resolve";

const item = (path: string, over: Partial<Item> = {}): Item => ({
  id: path,
  scope: "shared",
  name: path.slice(path.lastIndexOf("/") + 1),
  kind: "file",
  mime: "text/plain",
  size: 1,
  sha256: "",
  path,
  sourceDevice: "dev-1",
  sourceApp: "jolt",
  createdAt: "2026-12-12T09:00:00.000Z",
  modifiedAt: "2026-12-12T09:00:00.000Z",
  version: 1,
  trashed: false,
  tags: [],
  format: "plain",
  ...over,
});

describe("paths", () => {
  it("maps Shared paths to activePath and back, never URL-encoded", () => {
    expect(toActive("/")).toBe("netting://shared/");
    expect(toActive("/Snips/Line 3")).toBe("netting://shared/Snips/Line 3");
    expect(fromActive("netting://shared/Snips/Line 3")).toBe("/Snips/Line 3");
    expect(fromActive("netting://shared/")).toBe("/");
    expect(parentOf("/a/b")).toBe("/a");
    expect(parentOf("/a")).toBe("/");
    expect(ancestors("/a/b")).toEqual(["/a", "/a/b"]);
    expect(under("/a/b", "/a")).toBe(true);
    expect(under("/ab", "/a")).toBe(false);
    expect(under("/x", "/")).toBe(true);
  });

  it("accepts only clean absolute Shared paths", () => {
    for (const ok of ["/", "/a", "/a b/c.md"]) expect(isSharedPath(ok)).toBe(true);
    for (const bad of ["", "a", "/a/", "/a/../b", "/./a", "/a\\b", "/a//b", 7, null]) expect(isSharedPath(bad)).toBe(false);
    expect(parseDestination("netting://shared/Projects/Jolt/")).toBe("/Projects/Jolt");
    expect(parseDestination("Projects")).toBe("/Projects");
    expect(parseDestination("/a/../b")).toBeNull();
    expect(nameProblem("a/b")).toMatch(/cannot contain/);
    expect(nameProblem("  ")).toMatch(/Type a name/);
    expect(nameProblem("ok.md")).toBeNull();
  });
});

describe("format", () => {
  it("writes From as device name · app label, the type and the size", () => {
    const names = new Map([["dev-2", "pc-2"]]);
    expect(itemFrom(item("/x.md", { sourceDevice: "dev-2", sourceApp: "claude-code" }), names)).toBe("pc-2 · Claude Code");
    expect(itemFrom(item("/x.md", { sourceApp: "other-app" }), new Map([["dev-1", "pc-1"]]))).toBe("pc-1 · Other app");
    expect(typeLabel(item("/a", { kind: "folder" }))).toBe("File folder");
    expect(typeLabel(item("/a.md"))).toBe("Markdown file");
    expect(typeLabel(item("/a.xyz"))).toBe("XYZ file");
    expect(sizeText(13)).toBe("13 B");
    expect(sizeText(2048)).toBe("2.0 KB");
  });

  it("names a copy `name (pc).ext`, then `(pc 2)` while taken", () => {
    expect(copyName("note.md", "pc-1", () => false)).toBe("note (pc-1).md");
    expect(copyName("README", "pc-1", () => false)).toBe("README (pc-1)");
    const taken = new Set(["note (pc-1).md", "note (pc-1 2).md"]);
    expect(copyName("note.md", "pc-1", (n) => taken.has(n))).toBe("note (pc-1 3).md");
  });

  it("sorts folders first, then files, each in the chosen order", () => {
    const list = [item("/b.txt", { size: 5 }), item("/z", { kind: "folder" }), item("/a.txt", { size: 9 }), item("/c", { kind: "folder" })];
    expect(sortItems(list, "name", 1, new Map()).map((i) => i.name)).toEqual(["c", "z", "a.txt", "b.txt"]);
    expect(sortItems(list, "size", -1, new Map()).map((i) => i.name)).toEqual(["z", "c", "a.txt", "b.txt"]);
  });
});

describe("bridge checks (checkSharedCall)", () => {
  it("passes good calls and refuses bad ones before anything is sent", () => {
    expect(checkSharedCall("list", ["/a"])).toEqual({ op: "list", args: ["/a"] });
    expect(checkSharedCall("put", ["/a.txt", new Uint8Array([1]), 3]).args).toHaveLength(3);
    for (const [op, args] of [
      ["rm", ["/a"]],
      ["list", ["../etc"]],
      ["move", ["/a"]],
      ["put", ["/a", "text"]],
      ["put", ["/a", new Uint8Array(), -1]],
      ["search", [""]],
      ["devices", [1]],
      ["list", "/a"],
    ] as const) {
      expect(() => checkSharedCall(op, args), `${op}`).toThrow(ApiError);
    }
  });

  it("carries a 409 conflict with the other version across the bridge", async () => {
    const current = item("/n.md", { version: 2 });
    const api = { put: async () => Promise.reject(new ApiError(409, "conflict", "changed", current)) } as unknown as SharedApi;
    const reply = await runSharedCall(api, "put", ["/n.md", new Uint8Array([1]), 1]);
    expect(reply).toEqual({ error: { status: 409, code: "conflict", message: "changed", current } });
    const page = ipcApi(async () => reply);
    await expect(page.put("/n.md", new Uint8Array([1]), 1)).rejects.toMatchObject({ status: 409, code: "conflict", current });
  });

  it("the http api calls the Agent's core relay and reads a conflict", async () => {
    const calls: string[] = [];
    const current = item("/n.md", { version: 2 });
    const api = createHttpApi(async (url, init) => {
      calls.push(`${init?.method} ${url}`);
      return { ok: false, status: 409, json: async () => ({ error: { code: "conflict", message: "changed" }, current }), arrayBuffer: async () => new ArrayBuffer(0) };
    }, "http://127.0.0.1:9/");
    await expect(api.put("/n.md", new Uint8Array([1]), 1)).rejects.toMatchObject({ code: "conflict", current });
    expect(calls).toEqual(["PUT http://127.0.0.1:9/v1/core/fs/file?path=%2Fn.md&ifVersion=1"]);
  });
});

/** A tiny in-memory Shared for the conflict actions. */
function memoryApi() {
  const files = new Map<string, { bytes: Uint8Array; version: number }>();
  const trashed: string[] = [];
  const api = {
    list: async (folder: string) => [...files.keys()].filter((p) => parentOf(p) === folder).map((p) => item(p)),
    put: async (path: string, bytes: Uint8Array, ifVersion?: number) => {
      const f = files.get(path);
      if (ifVersion !== undefined && f && f.version !== ifVersion) throw new ApiError(409, "conflict", "changed", item(path, { version: f.version }));
      files.set(path, { bytes, version: (f?.version ?? 0) + 1 });
      return item(path);
    },
    stat: async (path: string) => item(path, { version: files.get(path)?.version }),
    trash: async (path: string) => {
      files.delete(path);
      trashed.push(path);
      return { id: `t-${trashed.length}`, item: item(path, { trashed: true }) };
    },
  } as unknown as SharedApi;
  return { api, files, trashed };
}

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe("conflict actions (performChoice)", () => {
  const base = { path: "/d/note.md", theirsVersion: 2, baseText: "a\nb\nc\n", pc: "pc-1", theirsPc: "pc-2" };
  it("Save as a copy writes note (pc-1).md and leaves the other version", async () => {
    const m = memoryApi();
    m.files.set("/d/note.md", { bytes: enc("theirs\n"), version: 2 });
    m.files.set("/d/note (pc-1).md", { bytes: enc("old copy\n"), version: 1 });
    const r = await performChoice(m.api, "copy", { ...base, mine: enc("mine\n"), theirs: enc("theirs\n") });
    expect(r.written).toBe("/d/note (pc-1 2).md");
    expect(dec(m.files.get("/d/note (pc-1 2).md")?.bytes)).toBe("mine\n");
    expect(m.files.get("/d/note.md")?.version).toBe(2);
  });

  it("Merge writes the three-way merge with ifVersion of the other version", async () => {
    const m = memoryApi();
    m.files.set("/d/note.md", { bytes: enc("a\nb\nC\n"), version: 2 });
    await performChoice(m.api, "merge", { ...base, mine: enc("A\nb\nc\n"), theirs: enc("a\nb\nC\n") });
    expect(dec(m.files.get("/d/note.md")?.bytes)).toBe("A\nb\nC\n");
    expect(m.files.get("/d/note.md")?.version).toBe(3);
  });

  it("Overwrite sends the other version to Trash, then writes mine", async () => {
    const m = memoryApi();
    m.files.set("/d/note.md", { bytes: enc("theirs\n"), version: 2 });
    const r = await performChoice(m.api, "overwrite", { ...base, mine: enc("mine\n"), theirs: enc("theirs\n") });
    expect(m.trashed).toEqual(["/d/note.md"]);
    expect(r.trashed).toEqual({ id: "t-1", name: "note.md", path: "/d/note.md" });
    expect(dec(m.files.get("/d/note.md")?.bytes)).toBe("mine\n");
  });

  it("Overwrite refuses when the other version was saved again since the window opened", async () => {
    const m = memoryApi();
    m.files.set("/d/note.md", { bytes: enc("newer\n"), version: 3 });
    await expect(performChoice(m.api, "overwrite", { ...base, mine: enc("mine\n"), theirs: enc("theirs\n") })).rejects.toMatchObject({ status: 409 });
    expect(m.trashed).toEqual([]);
    expect(dec(m.files.get("/d/note.md")?.bytes)).toBe("newer\n");
  });

  it("Cancel writes nothing; the view refuses Merge for binary with a reason", async () => {
    const m = memoryApi();
    expect(await performChoice(m.api, "cancel", { ...base, mine: enc("x"), theirs: enc("y") })).toEqual({});
    expect(m.files.size).toBe(0);
    const side = { name: "p.png", size: 3, modifiedAt: "2026-12-12T09:00:00.000Z", from: "pc-1 · Jolt" };
    const v = conflictView("/p.png", side, side, new Uint8Array([0, 1, 2]), new Uint8Array([0, 3]));
    expect(v.merge.ok).toBe(false);
    expect(v.diff).toBeUndefined();
    const t = conflictView("/n.md", side, side, enc("a\n"), enc("b\n"));
    expect(t.diff).toEqual([
      { op: "-", text: "a" },
      { op: "+", text: "b" },
    ]);
  });
});
