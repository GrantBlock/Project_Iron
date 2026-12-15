// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INK_SUFFIX, inkAssetPath, inkEmbed, inkEmbedsIn, inkPreviewPath, isInkEmbed, isInkName, newInkName, parseInk, serializeInk, textElementsOf, type InkScene } from "../src/ink/format";

// T12 acceptance (Lydia, before the code): the pure helpers of `src/ink/format.ts` (test/T12-CONTRACT.md "Names used by Vitest"): the Obsidian Excalidraw plugin's
// `.excalidraw.md` layout, read (plain and compressed) and written, and the names and paths of an ink file. Red until the module exists. No Excalidraw code runs here.
const fixture = (n: string) => readFileSync(new URL(`./fixtures/ink/${n}`, import.meta.url), "utf8");
const FIXTURE_IDS = ["fixtureStroke1", "fixtureRect01", "fixtureText01"];

const scene = (over: Partial<InkScene> = {}): InkScene => ({
  type: "excalidraw",
  version: 2,
  source: "https://excalidraw.com",
  elements: [
    { id: "a1", type: "freedraw", x: 1, y: 2, width: 10, height: 5, isDeleted: false, points: [[0, 0], [10, 5]] },
    { id: "t1", type: "text", x: 5, y: 9, width: 40, height: 20, isDeleted: false, text: "pinch 3/8 in" },
    { id: "gone", type: "rectangle", x: 0, y: 0, width: 4, height: 4, isDeleted: true },
  ],
  appState: { viewBackgroundColor: "#ffffff" },
  files: {},
  ...over,
});

describe("names and paths", () => {
  it("an ink file is ink-<ULID>.excalidraw.md; a taken name gets a new id", () => {
    expect(INK_SUFFIX).toBe(".excalidraw.md");
    const a = newInkName([]);
    expect(a).toMatch(/^ink-[0-9A-HJKMNP-TV-Z]{26}\.excalidraw\.md$/);
    expect(isInkName(a)).toBe(true);
    let n = 0;
    const ids = ["AAAAAAAAAAAAAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBBBBBBBBBBBB"];
    expect(newInkName(["ink-AAAAAAAAAAAAAAAAAAAAAAAAAA.excalidraw.md"], () => ids[n++]!)).toBe("ink-BBBBBBBBBBBBBBBBBBBBBBBBBB.excalidraw.md");
    expect(newInkName([a])).not.toBe(a);
  });
  it("isInkName is only for names Distill made; isInkEmbed takes any .excalidraw.md target (Obsidian's own, A)", () => {
    expect(isInkName("ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.md")).toBe(true);
    for (const bad of ["ink-short.excalidraw.md", "Sketch.excalidraw.md", "ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.md", "ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.svg"]) expect(isInkName(bad), bad).toBe(false);
    for (const ok of ["ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.md", "Site sketch.excalidraw.md", "a/b/Drawing 1.EXCALIDRAW.md"]) expect(isInkEmbed(ok), ok).toBe(true);
    for (const no of ["pic.png", "note.md", "x.excalidraw", "x.excalidraw.svg"]) expect(isInkEmbed(no), no).toBe(false);
  });
  it("the embed is ![[name]], the file is <note>.assets/<name>, the cached preview is <note>.assets/<name without .md>.svg", () => {
    const name = "ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.md";
    expect(inkEmbed(name)).toBe(`![[${name}]]`);
    expect(inkAssetPath("Projects/Conveyor retrofit.md", name)).toBe(`Projects/Conveyor retrofit.assets/${name}`);
    expect(inkAssetPath("Line 3 guides.md", name)).toBe(`Line 3 guides.assets/${name}`);
    expect(inkPreviewPath("Projects/Conveyor retrofit.md", name)).toBe("Projects/Conveyor retrofit.assets/ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.svg");
  });
  it("embeds in a note: the ink names in order, none inside a code fence or an inline code span, other embeds ignored", () => {
    const text = "# T\n\n![[ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.md]]\n![[pic.png]]\ntext ![[Site sketch.excalidraw.md]] more\n```\n![[fenced.excalidraw.md]]\n```\n`![[inline.excalidraw.md]]`\n![[Site sketch.excalidraw.md|300]]\n";
    expect(inkEmbedsIn(text)).toEqual(["ink-01JF3Z9A6Q2W9X7V4T0RMB5N1D.excalidraw.md", "Site sketch.excalidraw.md", "Site sketch.excalidraw.md"]);
    expect(inkEmbedsIn("no embeds [[Link]]")).toEqual([]);
  });
});

describe("reading the plugin's file (T12-2)", () => {
  it("the plain fixture: front matter key, sections, a json block that parses to the scene", () => {
    const r = parseInk(fixture("plain.excalidraw.md"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.compressed).toBe(false);
    expect(r.scene.type).toBe("excalidraw");
    expect(r.scene.elements.map((e) => e.id)).toEqual(FIXTURE_IDS);
    expect(r.scene.elements.map((e) => e.type)).toEqual(["freedraw", "rectangle", "text"]);
  });
  it("the compressed fixture (lz-string base64, as Obsidian writes it) gives the same scene", () => {
    const plain = parseInk(fixture("plain.excalidraw.md"));
    const comp = parseInk(fixture("compressed.excalidraw.md"));
    expect(comp.ok && plain.ok).toBe(true);
    if (!comp.ok || !plain.ok) return;
    expect(comp.compressed).toBe(true);
    expect(comp.scene).toEqual(plain.scene);
  });
  it("a compressed block split over several lines (the plugin wraps it) and CRLF line ends still parse", () => {
    const t = fixture("compressed.excalidraw.md").replace(/```compressed-json\n([^\n]+)\n```/, (_m, b: string) => `\`\`\`compressed-json\n${b.match(/.{1,64}/g)!.join("\n")}\n\`\`\``);
    const r = parseInk(t);
    expect(r.ok && r.scene.elements.length).toBe(3);
    const crlf = parseInk(fixture("plain.excalidraw.md").replace(/\n/g, "\r\n"));
    expect(crlf.ok && crlf.scene.elements.length).toBe(3);
  });
  it("text elements: the non-deleted ones, with their ids", () => {
    const r = parseInk(fixture("plain.excalidraw.md"));
    expect(r.ok && textElementsOf(r.scene)).toEqual([{ id: "fixtureText01", text: "add 2 in lead-in here" }]);
    expect(textElementsOf(scene())).toEqual([{ id: "t1", text: "pinch 3/8 in" }]);
  });
  it("what is not a drawing is refused with a reason, never thrown: no plugin key, no Drawing section, broken JSON, broken compressed data, not a scene", () => {
    const plain = fixture("plain.excalidraw.md");
    const cases: [string, RegExp][] = [
      [plain.replace("excalidraw-plugin: parsed", "other: key"), /excalidraw/i],
      [plain.replace("## Drawing", "## Other"), /drawing/i],
      [plain.replace(/```json\n[\s\S]*?\n```/, "```json\n{ not json\n```"), /json/i],
      [fixture("compressed.excalidraw.md").replace(/```compressed-json\n[^\n]+\n```/, "```compressed-json\n!!!!\n```"), /compress|json|drawing/i],
      [plain.replace(/```json\n[\s\S]*?\n```/, '```json\n{"type":"excalidraw","elements":"no"}\n```'), /scene|elements/i],
      [plain.replace(/```json\n[\s\S]*?\n```/, '```json\n{"type":"other","elements":[]}\n```'), /scene|excalidraw/i],
      ["", /excalidraw/i],
      ["# just a note\n", /excalidraw/i],
    ];
    for (const [text, why] of cases) {
      const r = parseInk(text);
      expect(r.ok, text.slice(0, 40)).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(why);
    }
  });
  it("an element without an id or a position is not a scene", () => {
    const bad = serializeInk(scene()).replace(/"id":\s*"a1",?/, "");
    expect(parseInk(bad).ok).toBe(false);
  });
});

describe("writing the file (T12-2)", () => {
  it("the layout the plugin writes: front matter excalidraw-plugin: parsed, # Excalidraw Data, ## Text Elements with `text ^id`, %%, ## Drawing, a json block, %%", () => {
    const out = serializeInk(scene());
    expect(out.startsWith("---\n")).toBe(true);
    expect(out).toMatch(/^---\n(?:\n)?excalidraw-plugin: parsed\n(?:tags: \[excalidraw\]\n)?(?:\n)?---\n/);
    const iData = out.indexOf("# Excalidraw Data");
    const iText = out.indexOf("## Text Elements");
    const iDraw = out.indexOf("%%\n## Drawing\n```json\n");
    expect(iData).toBeGreaterThan(0);
    expect(iText).toBeGreaterThan(iData);
    expect(iDraw).toBeGreaterThan(iText);
    expect(out.slice(iText, iDraw)).toContain("pinch 3/8 in ^t1\n");
    expect(out.trimEnd().endsWith("```\n%%")).toBe(true);
    expect(out).toMatch(/\n```\n%%\n?$/);
  });
  it("deleted elements are not written (A); the ids of the others are kept; reading it back gives the same elements", () => {
    const out = serializeInk(scene());
    expect(out).not.toContain('"gone"');
    const r = parseInk(out);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.compressed).toBe(false);
    expect(r.scene.elements).toEqual(scene().elements.filter((e) => !e.isDeleted));
    expect(r.scene.elements.map((e) => e.id)).toEqual(["a1", "t1"]);
  });
  it("writing what was read keeps every id and every element field, plain and compressed", () => {
    for (const name of ["plain.excalidraw.md", "compressed.excalidraw.md"]) {
      const first = parseInk(fixture(name));
      if (!first.ok) throw new Error(first.reason);
      const again = parseInk(serializeInk(first.scene, { compress: first.compressed }));
      expect(again.ok, name).toBe(true);
      if (!again.ok) continue;
      expect(again.compressed, name).toBe(first.compressed);
      expect(again.scene.elements, name).toEqual(first.scene.elements);
    }
  });
  it("compress: true writes a compressed-json block that reads back to the same scene", () => {
    const out = serializeInk(scene(), { compress: true });
    expect(out).toContain("```compressed-json\n");
    expect(out).not.toContain("```json");
    const r = parseInk(out);
    expect(r.ok && r.compressed).toBe(true);
    expect(r.ok && r.scene.elements.map((e) => e.id)).toEqual(["a1", "t1"]);
  });
  it("the same scene gives the same bytes, and an empty scene is a valid drawing with no text lines", () => {
    expect(serializeInk(scene())).toBe(serializeInk(scene()));
    const empty = serializeInk(scene({ elements: [] }));
    const r = parseInk(empty);
    expect(r.ok && r.scene.elements).toEqual([]);
    expect(empty).toContain("## Text Elements\n");
  });
  it("text that looks like the file's own syntax cannot break the Text Elements section or the block", () => {
    const evil = scene({ elements: [{ id: "t9", type: "text", x: 0, y: 0, width: 1, height: 1, isDeleted: false, text: "```\n%%\n## Drawing" }] });
    const out = serializeInk(evil);
    const r = parseInk(out);
    expect(r.ok && r.scene.elements).toEqual(evil.elements);
  });
});
