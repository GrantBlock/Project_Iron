// @vitest-environment node
// T5 (Lydia, written before the code): packs. Ticket ../../tickets/T5-prompt-packs.md; SPEC "Packs".
//
// ===================== THE CONTRACT (for Hrongar) =====================
// Files: products/frag/packs/<id>/pack.json + icon.svg (the data), src/frag/packs.ts (the loader, pure), src/frag/bundledPacks.ts.
//
//   export interface Pack { id: string; name: string; animal?: string; motto?: string; personality?: string;
//                           subjects: string[]; tools: string[]; enabled: boolean; scope: "local" | "shared"; icon: string /* icon.svg text */ }
//   export const PACK_ORDER = ["frag", "thud", "batter", "quiver"] as const;
//   export interface PackFs { readDir(dir: string): string[]; readFile(path: string): string }  // sync (A); readFile throws when missing
//   export function loadPacks(fs: PackFs, dir: string, join?: (...p: string[]) => string): { packs: Pack[]; warnings: string[] }
//   export function enabledPacks(packs: readonly Pack[]): Pack[]       // enabled === true only, same order
//
// loadPacks: for each entry of readDir(dir) read `<dir>/<entry>/pack.json` and `<dir>/<entry>/icon.svg`. A pack is valid when: pack.json is
//   JSON, an object, `id` equals the folder name, `name` is a non-empty string, `subjects` and `tools` are arrays of strings, `enabled` is a
//   boolean, `scope` is "local" or "shared", animal/motto/personality are strings when present, and icon.svg is readable (icon = its text).
//   A broken pack (unreadable, bad JSON, wrong type, id/folder mismatch, icon missing) is SKIPPED and adds one string to `warnings` that
//   contains the folder name. Nothing throws. Order: the ids of PACK_ORDER first (in that order), then the others by id.
//
// The real folder products/frag/packs/ (tested below): frag (standard: no animal, motto or personality; first; enabled; icon = the default
//   mark design/icons/frag-mark.svg byte for byte), thud (enabled; animal a non-empty string; personality and motto each containing
//   "[placeholder]"; icon = a copy of design/icon-canvas/thud-icon-512-olive.svg or -black.svg), batter and quiver (enabled:false; an
//   icon.svg that is an <svg> placeholder). Every pack's `subjects` are ids from src/frag/subjects.ts; frag's lists all five.
//
// Bundling (A): the renderer gets the same list from src/frag/bundledPacks.ts: `export const bundledPacks: Pack[]` built with Vite
//   import.meta.glob("../../../packs/*/{pack.json,icon.svg}", { eager: true, query: "?raw", import: "default" }) through loadPacks
//   (so a broken pack is skipped there too, with console.warn). It must equal loadPacks over the real folder.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { enabledPacks, loadPacks, PACK_ORDER, type PackFs } from "./packs";
import { bundledPacks } from "./bundledPacks";
import { SUBJECTS } from "./subjects";

const REAL = path.resolve(process.cwd(), "../packs");
const realFs: PackFs = { readDir: (d) => readdirSync(d).sort(), readFile: (p) => readFileSync(p, "utf8") };
const design = (...p: string[]) => readFileSync(path.resolve(process.cwd(), "../design", ...p), "utf8");

/** A fake folder: { "thud/pack.json": "...", "thud/icon.svg": "<svg/>" }. */
function fake(files: Record<string, string>): PackFs {
  return {
    readDir: () => [...new Set(Object.keys(files).map((k) => k.split("/")[0]))],
    readFile: (p) => {
      const key = p.replace(/^\/packs\//, "");
      if (!(key in files)) throw new Error(`ENOENT ${p}`);
      return files[key];
    },
  };
}
const pack = (id: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ id, name: id.toUpperCase(), subjects: ["general"], tools: [], enabled: true, scope: "shared", ...over });
const good = (id: string, over: Record<string, unknown> = {}): Record<string, string> => ({ [`${id}/pack.json`]: pack(id, over), [`${id}/icon.svg`]: `<svg id="${id}"/>` });

describe("loadPacks with a fake folder", () => {
  it("loads valid packs with their icon text, in frag, thud, batter, quiver order, others after by id", () => {
    const { packs, warnings } = loadPacks(fake({ ...good("zed"), ...good("quiver"), ...good("frag"), ...good("batter"), ...good("alpha"), ...good("thud") }), "/packs");
    expect(packs.map((p) => p.id)).toEqual(["frag", "thud", "batter", "quiver", "alpha", "zed"]);
    expect(warnings).toEqual([]);
    expect(packs[0]).toMatchObject({ id: "frag", name: "FRAG", enabled: true, scope: "shared", icon: '<svg id="frag"/>' });
    expect([...PACK_ORDER]).toEqual(["frag", "thud", "batter", "quiver"]);
  });

  it("keeps the optional character fields when present", () => {
    const { packs } = loadPacks(fake(good("thud", { animal: "bear", motto: "m", personality: "p" })), "/packs");
    expect(packs[0]).toMatchObject({ animal: "bear", motto: "m", personality: "p" });
  });

  it.each([
    ["bad JSON", { "bad/pack.json": "{nope", "bad/icon.svg": "<svg/>" }],
    ["not an object", { "bad/pack.json": "[1]", "bad/icon.svg": "<svg/>" }],
    ["id differs from the folder", { "bad/pack.json": pack("not-bad"), "bad/icon.svg": "<svg/>" }],
    ["empty name", good("bad", { name: "" })],
    ["subjects not strings", good("bad", { subjects: [1] })],
    ["tools missing", good("bad", { tools: undefined })],
    ["enabled not a boolean", good("bad", { enabled: "yes" })],
    ["scope not local or shared", good("bad", { scope: "everyone" })],
    ["motto not text", good("bad", { motto: 5 })],
    ["no icon.svg", { "bad/pack.json": pack("bad") }],
    ["no pack.json", { "bad/icon.svg": "<svg/>" }],
  ])("a broken pack (%s) is skipped with a warning naming the folder; the others still load", (_n, broken) => {
    const { packs, warnings } = loadPacks(fake({ ...good("frag"), ...(broken as Record<string, string>) }), "/packs");
    expect(packs.map((p) => p.id)).toEqual(["frag"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("bad");
  });

  it("a folder that cannot be listed gives no packs and a warning, never a throw", () => {
    const r = loadPacks({ readDir: () => { throw new Error("EACCES"); }, readFile: () => "" }, "/packs");
    expect(r.packs).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
});

describe("enabledPacks", () => {
  it("offers only enabled packs, in order", () => {
    const { packs } = loadPacks(fake({ ...good("frag"), ...good("thud"), ...good("batter", { enabled: false }), ...good("quiver", { enabled: false }) }), "/packs");
    expect(packs).toHaveLength(4);
    expect(enabledPacks(packs).map((p) => p.id)).toEqual(["frag", "thud"]);
  });
});

describe("the real products/frag/packs folder", () => {
  const { packs, warnings } = loadPacks(realFs, REAL, path.join);
  const by = (id: string) => packs.find((p) => p.id === id)!;

  it("has four valid packs, no warnings, in order frag, thud, batter, quiver", () => {
    expect(warnings).toEqual([]);
    expect(packs.map((p) => p.id)).toEqual(["frag", "thud", "batter", "quiver"]);
  });

  it("Frag is standard: no animal, motto or personality; enabled; the default mark as icon", () => {
    const f = by("frag");
    expect(f).toMatchObject({ name: "Frag", enabled: true });
    expect(f.animal).toBeUndefined();
    expect(f.motto).toBeUndefined();
    expect(f.personality).toBeUndefined();
    expect(f.icon).toBe(design("icons", "frag-mark.svg"));
  });

  it("Thud is enabled with [placeholder] personality and motto, and a copied (never redrawn) icon-canvas icon", () => {
    const t = by("thud");
    expect(t.enabled).toBe(true);
    expect(t.name).toBe("Thud");
    expect(typeof t.animal === "string" && t.animal.length > 0).toBe(true);
    expect(t.personality).toContain("[placeholder]");
    expect(t.motto).toContain("[placeholder]");
    expect([design("icon-canvas", "thud-icon-512-olive.svg"), design("icon-canvas", "thud-icon-512-black.svg")]).toContain(t.icon);
  });

  it("Batter and Quiver are disabled, so only Frag and Thud are offered", () => {
    expect(by("batter").enabled).toBe(false);
    expect(by("quiver").enabled).toBe(false);
    for (const id of ["batter", "quiver"]) expect(by(id).icon).toMatch(/<svg/);
    expect(enabledPacks(packs).map((p) => p.id)).toEqual(["frag", "thud"]);
  });

  it("every pack lists known subjects; Frag lists all five; scope is local or shared", () => {
    const ids = SUBJECTS.map((s) => s.id);
    for (const p of packs) {
      expect(["local", "shared"]).toContain(p.scope);
      for (const s of p.subjects) expect(ids).toContain(s);
    }
    expect([...by("frag").subjects].sort()).toEqual([...ids].sort());
  });

  it("the bundled list for the renderer equals the folder", () => {
    expect(bundledPacks).toEqual(packs);
  });
});
