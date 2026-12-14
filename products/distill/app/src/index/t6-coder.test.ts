// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment jsdom
// Coder tests (Hrongar, T6): the small helpers under the contract's modules. Lydia's acceptance tests are in test/t6-*.
import { describe, expect, it } from "vitest";
import { bodyLineOffset, frontMatterBroken, frontMatterRange, refOf } from "../editor/workspace";
import type { LibraryView, Platform } from "../platform/types";
import { AppIndex } from "./appIndex";
import { renameWithLinks, undoBatch, type BatchHost } from "./batch";
import { eachLimited } from "./limit";
import { encodeMdPath, relativePath, uniqueForm } from "./forms";
import { isAttachmentTarget, normalizePath } from "./links";
import { buildTagTree, visibleRows } from "./tags";

const enc = (s: string) => new TextEncoder().encode(s);

describe("link forms", () => {
  const paths = ["A.md", "x/A.md", "y/x/A.md", "B.md"];
  it("shortest unique form, at least the asked folder parts, /path when no suffix is unique", () => {
    expect(uniqueForm(paths, "B.md")).toBe("B");
    expect(uniqueForm(paths, "B.md", 1)).toBe("B");
    expect(uniqueForm(paths, "y/x/A.md")).toBe("y/x/A");
    expect(uniqueForm(paths, "A.md")).toBe("/A");
    expect(uniqueForm(paths, "x/A.md")).toBe("/x/A");
  });
  it("relative paths and Markdown encoding", () => {
    expect(relativePath("a/b/N.md", "a/c/M.md")).toBe("../c/M.md");
    expect(relativePath("N.md", "a/M.md")).toBe("a/M.md");
    expect(encodeMdPath("a b/(c).md", false)).toBe("a%20b/%28c%29.md");
    expect(encodeMdPath("a b.md", true)).toBe("a b.md");
    expect(normalizePath("a/./b/../c")).toBe("a/c");
    expect(normalizePath("../x")).toBeNull();
  });
  it("attachment targets", () => {
    expect(isAttachmentTarget("pic.png")).toBe(true);
    expect(isAttachmentTarget("Rev 1.2")).toBe(false);
    expect(isAttachmentTarget("Note.md")).toBe(false);
    expect(isAttachmentTarget("Note")).toBe(false);
  });
});

describe("editor helpers", () => {
  it("refOf splits heading and block", () => {
    expect(refOf("Note#Head")).toEqual({ target: "Note", heading: "Head", block: null, type: "wiki" });
    expect(refOf("Note#^b1")).toEqual({ target: "Note", heading: null, block: "b1", type: "wiki" });
    expect(refOf(" Note ")).toEqual({ target: "Note", heading: null, block: null, type: "wiki" });
  });
  it("front matter range, even when it does not parse; body line offset", () => {
    expect(frontMatterRange("---\na: 1\n---\nbody")).toEqual({ start: 4, end: 9 });
    expect(frontMatterRange("---\na: [\n---\nbody")).toEqual({ start: 4, end: 9 });
    expect(frontMatterRange("no fm")).toBeNull();
    expect(bodyLineOffset(enc("---\na: 1\n---\n# H\n"))).toBe(3);
    expect(bodyLineOffset(enc("﻿---\r\na: 1\r\n---\r\n# H\r\n"))).toBe(3);
    expect(bodyLineOffset(enc("# H\n"))).toBe(0);
    expect(bodyLineOffset(null)).toBe(0);
  });
});

describe("tag rows", () => {
  it("children only under an expanded parent, in order, with depth", () => {
    const tree = buildTagTree([["a/b", "c"], ["a"]]);
    expect(visibleRows(tree, () => false).map((r) => [r.node.tag, r.depth])).toEqual([["a", 0], ["c", 0]]);
    expect(visibleRows(tree, (t) => t === "a").map((r) => [r.node.tag, r.depth, r.node.own])).toEqual([["a", 0, 1], ["a/b", 1, 1], ["c", 0, 1]]);
  });
});

// ---- review r1 fixes (Hrongar) ------------------------------------------------------------------------------------
describe("bounded reads", () => {
  it("eachLimited runs every item, never more than the limit at once", async () => {
    let now = 0;
    let most = 0;
    const seen: number[] = [];
    await eachLimited([...Array(40).keys()], 16, async (i) => {
      now++;
      most = Math.max(most, now);
      await new Promise((r) => setTimeout(r, 1));
      seen.push(i);
      now--;
    });
    expect(most).toBe(16);
    expect(seen.sort((a, b) => a - b)).toEqual([...Array(40).keys()]);
    await eachLimited([], 16, async () => undefined);
  });
});

describe("front matter that does not parse", () => {
  it("is broken only with both fences and YAML that does not parse into keys", () => {
    expect(frontMatterBroken(enc("---\ntitle: [unclosed\ntags: a\n---\nbody\n"))).toBe(true);
    expect(frontMatterBroken(enc("---\n- a\n- b\n---\nbody\n"))).toBe(true);
    expect(frontMatterBroken(enc("---\ntitle: ok\n---\nbody\n"))).toBe(false);
    expect(frontMatterBroken(enc("---\n---\nbody\n"))).toBe(false);
    expect(frontMatterBroken(enc("---\ntitle: [unclosed\nno closing fence\n"))).toBe(false);
    expect(frontMatterBroken(enc("# no front matter\n"))).toBe(false);
    expect(frontMatterBroken(null)).toBe(false);
  });
});

/** A small in-memory store: enough of Platform for the index and the batch. */
function memPlatform(files: Record<string, string>, opts: { failWrite?: (n: number) => boolean; holdRead?: string } = {}) {
  const lib = new Map(Object.entries(files).map(([p, t]) => [p, { bytes: enc(t), rev: "r0" }]));
  let revs = 0;
  let writes = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const ops: string[] = [];
  const store = {
    async read(_l: string, p: string) {
      if (p === opts.holdRead) await gate;
      const f = lib.get(p);
      if (!f) throw new Error(`not-found: ${p}`);
      return { bytes: f.bytes.slice(), rev: f.rev };
    },
    async write(_l: string, p: string, bytes: Uint8Array, o: { baseRev: string }) {
      ops.push(`write ${p}`);
      if (opts.failWrite?.(++writes)) throw new Error(`io: ${p}`);
      const f = lib.get(p);
      if (!f) throw new Error(`not-found: ${p}`);
      if (f.rev !== o.baseRev) return { ok: false as const, conflict: true as const, serverRev: f.rev };
      f.bytes = bytes.slice();
      f.rev = `r${++revs}`;
      return { ok: true as const, rev: f.rev };
    },
    async rename(_l: string, p: string, name: string) {
      const to = p.includes("/") ? `${p.slice(0, p.lastIndexOf("/"))}/${name}` : name;
      ops.push(`rename ${p} ${to}`);
      if (lib.has(to)) throw new Error(`exists: ${to}`);
      lib.set(to, lib.get(p)!);
      lib.delete(p);
      return { path: to };
    },
    async move(_l: string, p: string, to: string) {
      ops.push(`move ${p} ${to}`);
      if (lib.has(to)) throw new Error(`exists: ${to}`);
      lib.set(to, lib.get(p)!);
      lib.delete(p);
      return { path: to };
    },
  };
  const platform = { store, libraries: async () => [] } as unknown as Platform;
  const text = () => Object.fromEntries([...lib].map(([p, f]) => [p, new TextDecoder().decode(f.bytes)]).sort());
  return { platform, lib, ops, text, release, setFail: (f: (n: number) => boolean) => ((opts.failWrite = f), (writes = 0)) };
}
const view = (notes: string[]): LibraryView => ({ id: "L", name: "L", scope: "local", isObsidianVault: false, reachable: true, status: "local", notes });

describe("the index answers only when it can (review r1 must-fix 1)", () => {
  it("not ready before a list, while a read is held, and after a failed list", async () => {
    const m = memPlatform({ "A.md": "---\naliases: [Alpha]\n---\n# A\n", "B.md": "[[Alpha]]\n" }, { holdRead: "A.md" });
    const idx = new AppIndex(m.platform);
    expect(idx.ready).toBe(false);
    idx.sync([view(["A.md", "B.md"])], Date.now());
    await new Promise((r) => setTimeout(r, 5));
    expect(idx.canAnswer("L")).toBe(false);
    const wait = idx.whenAnswers("L", 2000);
    m.release();
    expect(await wait).toBe(true);
    expect(idx.resolve({ library: "L", path: "B.md" }, { target: "Alpha" })).toMatchObject({ status: "resolved", path: "A.md" });
    idx.listFailed();
    expect(idx.ready).toBe(false);
    expect(await idx.whenAnswers("L", 10)).toBe(false);
    idx.sync([view(["A.md", "B.md"])], Date.now());
    expect(idx.ready).toBe(true);
  });
  it("a library that leaves the list is forgotten", async () => {
    const m = memPlatform({ "A.md": "# A\n" });
    const idx = new AppIndex(m.platform);
    idx.sync([view(["A.md"])], Date.now());
    await idx.whenAnswers("L", 1000);
    expect(idx.index("L")).toBeDefined();
    idx.sync([], Date.now());
    expect(idx.index("L")).toBeUndefined();
  });
});

describe("Undo is all or nothing (review r1 must-fix 3)", () => {
  const seed = { "Old.md": "# Old\n", "A.md": "see [[Old]]\n", "B.md": "also [[Old|it]]\n", "C.md": "and [[Old#H]]\n" };
  async function renamed(failWrite?: (n: number) => boolean) {
    const m = memPlatform(seed, { failWrite });
    const index = new AppIndex(m.platform);
    index.sync([view(Object.keys(seed))], Date.now());
    await index.whenAnswers("L", 1000);
    const host: BatchHost = { platform: m.platform, index, flushLibrary: async () => undefined, applied: () => undefined, notes: () => [...m.lib.keys()] };
    const r = await renameWithLinks(host, "L", "Old.md", () => m.platform.store.rename("L", "Old.md", "New.md"));
    expect(r.batch!.notes).toBe(3);
    return { m, host, batch: r.batch!, after: m.text() };
  }
  it("refused before any write when the old path is taken; works once it is free", async () => {
    const { m, host, batch, after } = await renamed();
    m.lib.set("Old.md", { bytes: enc("squatter"), rev: "x" });
    m.ops.length = 0;
    expect(await undoBatch(host, batch)).toMatchObject({ ok: false, kind: "refused", why: "taken" });
    expect(m.ops).toEqual([]);
    m.lib.delete("Old.md");
    expect(m.text()).toEqual(after);
    expect(await undoBatch(host, batch)).toEqual({ ok: true });
    expect(m.text()).toEqual(Object.fromEntries(Object.entries(seed).sort()));
  });
  it("a write failing part-way rolls everything back, and the same batch undoes later", async () => {
    const { m, host, batch, after } = await renamed();
    m.setFail((n) => n === 3);
    expect(await undoBatch(host, batch)).toMatchObject({ ok: false, kind: "rolledBack" });
    expect(m.text()).toEqual(after);
    m.setFail(() => false);
    expect(await undoBatch(host, batch)).toEqual({ ok: true });
    expect(m.text()).toEqual(Object.fromEntries(Object.entries(seed).sort()));
  });
  it("a failing rollback is reported as partly done, and a second Undo finishes", async () => {
    const { m, host, batch } = await renamed();
    m.setFail((n) => n >= 3);
    const r = await undoBatch(host, batch);
    expect(r).toMatchObject({ ok: false, kind: "partly" });
    m.setFail(() => false);
    expect(await undoBatch(host, batch)).toEqual({ ok: true });
    expect(m.text()).toEqual(Object.fromEntries(Object.entries(seed).sort()));
  });
  it("the rename back failing puts the texts back", async () => {
    const { m, host, batch, after } = await renamed();
    const rename = m.platform.store.rename;
    m.platform.store.rename = async () => {
      throw new Error("io: disk");
    };
    expect(await undoBatch(host, batch)).toMatchObject({ ok: false, kind: "rolledBack" });
    expect(m.text()).toEqual(after);
    m.platform.store.rename = rename;
  });
});
