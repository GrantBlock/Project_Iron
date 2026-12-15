// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import LZ from "lz-string";
import { describe, expect, it } from "vitest";
import { INK_MAX_ELEMENTS, INK_MAX_FILES, INK_MAX_FILE_BYTES, INK_MAX_JSON_CHARS, INK_SUFFIX, inkAssetPath, inkEmbed, inkEmbedsIn, inkPreviewPath, isInkEmbed, isInkName, newInkName, parseInk, serializeInk, textElementsOf, type InkScene } from "../src/ink/format";

// T12 acceptance (Lydia, before the code): the pure helpers of `src/ink/format.ts` (test/T12-CONTRACT.md "Names used by Vitest"): the Obsidian Excalidraw plugin's
// `.excalidraw.md` layout, read (plain and compressed) and written, and the names and paths of an ink file. Red until the module exists. No Excalidraw code runs here.
const fixture = (n: string) => readFileSync(new URL(`./fixtures/ink/${n}`, import.meta.url), "utf8");
import { decompressBase64Bounded } from "../src/ink/lzBounded";
import { BIG_FILE, BOMB_FILE, OBSIDIAN_FILE, bigScene, drawingFile } from "./t12-fixtures";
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

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 must-fix 1: a hostile file is refused with a reason, before it can hang the page.
// The caps are named constants of src/ink/format.ts, placeholders the Coder picks (A); the tests only go to "cap + 1". Constraint (A): the caps stay small enough
// for a test to build cap + 1 (file at most 32 MiB, decompressed at most 64 MiB, at most 100,000 elements and 10,000 files, and the file cap is not under 8 MiB).
// ---------------------------------------------------------------------------------------------------------------------
describe("size bounds (review r1 must-fix 1)", () => {
  const fail = (text: string, why: RegExp) => {
    const t0 = Date.now();
    const r = parseInk(text);
    expect(r.ok, "refused").toBe(false);
    if (!r.ok) expect(r.reason).toMatch(why);
    return Date.now() - t0;
  };
  it("the caps are positive whole numbers", () => {
    for (const c of [INK_MAX_FILE_BYTES, INK_MAX_JSON_CHARS, INK_MAX_ELEMENTS, INK_MAX_FILES]) expect(Number.isInteger(c) && c > 0).toBe(true);
    expect(INK_MAX_FILE_BYTES).toBeGreaterThanOrEqual(8 * 1024 * 1024);
    expect(INK_MAX_FILE_BYTES).toBeLessThanOrEqual(32 * 1024 * 1024);
    expect(INK_MAX_JSON_CHARS, "room for the plugin's own dense pages (review r2)").toBeGreaterThanOrEqual(4 * 1024 * 1024);
    expect(INK_MAX_JSON_CHARS).toBeLessThanOrEqual(64 * 1024 * 1024);
    expect(INK_MAX_ELEMENTS).toBeLessThanOrEqual(100_000);
    expect(INK_MAX_FILES).toBeLessThanOrEqual(10_000);
  });
  it("a file over the size cap is refused as too large, before any decoding (so its broken content is not what is reported)", () => {
    fail("a".repeat(INK_MAX_FILE_BYTES + 1), /too large|size/i);
    fail(PLAIN_FILE_PADDED(INK_MAX_FILE_BYTES + 1), /too large|size/i);
  });
  it("the bounded decompressor itself, with a small cap: over the cap it stops and says too large, at the cap it returns the text (review r2: the cap no longer sets how slow the test is)", () => {
    const CAP = 100_000;
    const over = decompressBase64Bounded(LZ.compressToBase64("a".repeat(CAP + 1)), CAP);
    expect(over).toEqual({ ok: false, tooLarge: true });
    const at = decompressBase64Bounded(LZ.compressToBase64("a".repeat(CAP)), CAP);
    expect(at.ok).toBe(true);
    if (at.ok) expect(at.text).toBe("a".repeat(CAP));
    const mixed = Array.from({ length: 5000 }, (_, i) => `{"k${i}":[${i},${i * 3}],"s":"x\u2028é€"}`).join(",");
    const m = decompressBase64Bounded(LZ.compressToBase64(mixed), mixed.length);
    expect(m.ok && m.text === mixed).toBe(true);
    expect(decompressBase64Bounded(LZ.compressToBase64(mixed), mixed.length - 1)).toEqual({ ok: false, tooLarge: true });
  });
  it("the bounded decompressor on broken data says so, and is not 'too large'", () => {
    for (const bad of ["!!!!", "", "A", "////////"]) {
      const r = decompressBase64Bounded(bad, 100_000);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.tooLarge, bad).toBe(false);
    }
  });
  it("the pre-generated bomb (24 KB that expands past 64 MiB) stops at a small cap quickly, without building the output", () => {
    const block = /```compressed-json\n([^\n]+)\n```/.exec(BOMB_FILE)![1]!;
    expect(block.length, "the bomb is small").toBeLessThan(100_000);
    const t0 = Date.now();
    expect(decompressBase64Bounded(block, 100_000)).toEqual({ ok: false, tooLarge: true });
    expect(Date.now() - t0, "ms").toBeLessThan(1000);
  });
  it("parseInk refuses the pre-generated bomb as too large, quickly, whatever the cap is (it is over every cap the contract allows)", () => {
    const ms = fail(BOMB_FILE, /too large|size|limit/i);
    expect(ms, "refused in under 5 s").toBeLessThan(5000);
  });
  it("a legitimate compressed drawing of 3.57 MiB of JSON opens: the cap leaves room for real pages (review r2)", () => {
    const r = parseInk(BIG_FILE);
    expect(r.ok, r.ok ? "" : r.reason).toBe(true);
    if (!r.ok) return;
    expect(r.compressed).toBe(true);
    expect(r.scene.elements.map((e) => e.id)).toEqual(["bigStroke001", "bigRect00001"]);
    expect((r.scene.elements[0]!.points as unknown[]).length).toBe(330_000);
    expect(JSON.stringify(r.scene).length).toBeGreaterThan(3 * 1024 * 1024);
  }, 30_000);
  it("one element over the element cap is refused, naming the elements; one under is not refused for that", () => {
    fail(drawingFile(bigScene(INK_MAX_ELEMENTS + 1)), /too many|elements/i);
    const ok = parseInk(drawingFile(bigScene(INK_MAX_ELEMENTS)));
    expect(ok.ok).toBe(true);
  }, 30_000);
  it("one entry over the files cap is refused, naming the files", () => {
    fail(drawingFile(bigScene(1, INK_MAX_FILES + 1)), /too many|files/i);
    expect(parseInk(drawingFile(bigScene(1, INK_MAX_FILES))).ok).toBe(true);
  });
});
const PLAIN_FILE_PADDED = (n: number) => {
  const t = readFileSync(new URL("./fixtures/ink/plain.excalidraw.md", import.meta.url), "utf8");
  return t + "\n" + " ".repeat(Math.max(0, n - t.length - 1));
};

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 must-fix 2: what the plugin keeps outside the two managed parts survives an edit.
// serializeInk(scene, { compress?, base? }): `base` is the file as it was read; the output keeps it byte for byte except the Text Elements list and the Drawing block.
// ---------------------------------------------------------------------------------------------------------------------
describe("the rest of the plugin's file survives a save (review r1 must-fix 2)", () => {
  const original = readFileSync(new URL("./fixtures/ink/obsidian.excalidraw.md", import.meta.url), "utf8");
  // before the text list | the list | what follows it up to the drawing | the drawing fence | after the closing %%
  const split = (t: string) => {
    const m = /^([\s\S]*?## Text Elements\n)([\s\S]*?)(\n## Element Links[\s\S]*?%%\n## Drawing\n)```(?:compressed-)?json\n[\s\S]*?\n```(\n%%[\s\S]*)$/.exec(t);
    if (!m) return { before: "(the plugin's layout was lost)", list: "", between: "(the plugin's layout was lost)", after: "(the plugin's layout was lost)" };
    return { before: m[1]!, list: m[2]!, between: m[3]!, after: m[4]! };
  };
  const edited = (): InkScene => {
    const r = parseInk(original);
    if (!r.ok) throw new Error(r.reason);
    const s = r.scene;
    return { ...s, elements: [...s.elements.map((e) => (e.type === "text" ? { ...e, text: "changed text", originalText: "changed text" } : e)), { id: "newStroke1", type: "freedraw", x: 5, y: 5, width: 9, height: 3, isDeleted: false, points: [[0, 0], [9, 3]] }] };
  };

  it("the fixture is the plugin's layout with open-md, a custom key, a tag, a paragraph, Element Links, Embedded Files and a closing note", () => {
    expect(original).toContain("excalidraw-open-md: true");
    expect(original).toContain("tags: [excalidraw, mine]");
    expect(original).toContain("## Embedded Files\nabc123def456: [[pic.png]]");
    expect(parseInk(original).ok).toBe(true);
  });
  it("after an edit, everything before the Text Elements list, between it and the drawing, and after the drawing is the same bytes; the list and the drawing are new", () => {
    const out = serializeInk(edited(), { base: original });
    const a = split(original);
    const b = split(out);
    expect(b.before).toBe(a.before);
    expect(b.between).toBe(a.between);
    expect(b.after).toBe(a.after);
    expect(b.list).toContain("changed text ^fixtureText01");
    expect(b.list).not.toContain("add 2 in lead-in here");
    const r = parseInk(out);
    expect(r.ok && r.scene.elements.map((e) => e.id)).toEqual([...FIXTURE_IDS, "newStroke1"]);
  });
  it("the named pieces are all still there: open-md, the custom key, the tag, the paragraph, Element Links, Embedded Files, the closing note", () => {
    const out = serializeInk(edited(), { base: original });
    for (const piece of [
      "excalidraw-open-md: true\n",
      'excalidraw-link-prefix: "link: "\n',
      "tags: [excalidraw, mine]\n",
      "My own paragraph before the data, with **bold** and a [[link]].\n",
      "## Element Links\nfixtureRect01: [[Site visit]]\n",
      "## Embedded Files\nabc123def456: [[pic.png]]\n",
      "\nA closing note that Obsidian keeps below the drawing.\n",
    ]) expect(out, piece).toContain(piece);
  });
  it("the same with a compressed drawing and with CRLF line ends", () => {
    const comp = serializeInk(parseOk(original), { base: original, compress: true });
    const again = serializeInk(edited(), { base: comp, compress: true });
    expect(split(again).before).toBe(split(comp).before);
    expect(again).toContain("tags: [excalidraw, mine]");
    const crlf = original.replace(/\n/g, "\r\n");
    const outCrlf = serializeInk(edited(), { base: crlf });
    expect(outCrlf).toContain("excalidraw-open-md: true\r\n");
    expect(outCrlf).toContain("## Embedded Files\r\nabc123def456: [[pic.png]]");
  });
  it("without a base the old layout is written (a new drawing)", () => {
    const out = serializeInk(edited());
    expect(out).not.toContain("Embedded Files");
    expect(out).toMatch(/^---\n(?:\n)?excalidraw-plugin: parsed\n/);
  });
});
function parseOk(text: string): InkScene {
  const r = parseInk(text);
  if (!r.ok) throw new Error(r.reason);
  return r.scene;
}

// ---------------------------------------------------------------------------------------------------------------------
// Review r2 must-fix 2: a file whose layout is unusual is never silently cut down to the template. Either outcome passes (the Coder chooses, A): the managed part that is
// missing is inserted and everything else kept byte for byte, or the file is refused with a clear reason (parseInk says ok: false, or serializeInk throws an Error with a
// message). What must not happen: a result that has lost the extra front matter, Embedded Files or the trailing text.
// ---------------------------------------------------------------------------------------------------------------------
describe("an unusual layout is kept or refused, never silently cut down (review r2 must-fix 2)", () => {
  const TEXT_SECTION = /## Text Elements\n[\s\S]*?(?=\n## Element Links)\n?/;
  const drawing = /```json\n[\s\S]*?\n```/;
  const layouts: [string, string][] = [
    ["no Text Elements heading at all", OBSIDIAN_FILE.replace(TEXT_SECTION, "")],
    ["Text Elements after the Drawing block", OBSIDIAN_FILE.replace(TEXT_SECTION, "") + "\n## Text Elements\nadd 2 in lead-in here ^fixtureText01\n"],
    ["Text Elements twice", OBSIDIAN_FILE.replace("## Element Links", "## Text Elements\nstale copy ^fixtureText01\n\n## Element Links")],
    ["the Drawing block twice (the last one counts)", OBSIDIAN_FILE.replace("%%\n## Drawing\n", "%%\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"version\":2,\"source\":\"old\",\"elements\":[],\"appState\":{},\"files\":{}}\n```\n%%\n\n%%\n## Drawing\n")],
  ];
  const PIECES = [
    "excalidraw-open-md: true\n",
    'excalidraw-link-prefix: "link: "\n',
    "tags: [excalidraw, mine]\n",
    "My own paragraph before the data, with **bold** and a [[link]].\n",
    "## Embedded Files\nabc123def456: [[pic.png]]\n",
    "\nA closing note that Obsidian keeps below the drawing.\n",
  ];
  for (const [name, text] of layouts) {
    it(`${name}: the layout is what the test says it is`, () => {
      expect(drawing.test(text)).toBe(true);
      for (const piece of PIECES) expect(text, piece).toContain(piece);
    });
    it(`${name}: an edit and a save keeps open-md, the other keys, Embedded Files and the trailing text, or is refused with a reason`, () => {
      const r = parseInk(text);
      if (!r.ok) {
        expect(r.reason.length, "a refusal says why").toBeGreaterThan(8);
        return;
      }
      const edited: InkScene = { ...r.scene, elements: [...r.scene.elements, { id: "newStroke1", type: "freedraw", x: 5, y: 5, width: 9, height: 3, isDeleted: false, points: [[0, 0], [9, 3]] }] };
      let out: string;
      try {
        out = serializeInk(edited, { compress: r.compressed, base: text });
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
        expect((e as Error).message.length, "a refusal says why").toBeGreaterThan(8);
        return;
      }
      for (const piece of PIECES) expect(out, piece).toContain(piece);
      const back = parseInk(out);
      expect(back.ok, back.ok ? "" : back.reason).toBe(true);
      if (back.ok) expect(back.scene.elements.map((e) => e.id)).toEqual([...r.scene.elements.map((e) => e.id), "newStroke1"]);
    });
  }
});
