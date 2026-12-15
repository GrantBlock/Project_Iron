// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import LZ from "lz-string";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { bodyOf } from "../test/t5-fixtures";
import { installT12, t12 } from "../test/t12-fake-bridge";
import { BOMB_NAME, BOMB_NOTE, CACHED_NAME, CACHED_NOTE, HOSTILE_NOTE_TEXT, inkCaps, MANY_NAME, MANY_NOTE, OBSIDIAN_FILE, OBSIDIAN_NAME, OBSIDIAN_NOTE, bigScene, drawingFile, BROKEN_FILE, BROKEN_NOTE, COMPRESSED_FILE, COMPRESSED_NAME, COMPRESSED_NOTE, DRAW_NOTE, FIXTURE_IDS, LOCAL, MISSING_NOTE, PLAIN_FILE, SKETCH_NAME, SKETCH_NOTE, assetsOf, sceneOf, t12Seed } from "../test/t12-fixtures";
import { editor, noteRow, openNote, state as baseState } from "../test/t6-ui";

// T12 acceptance (Lydia, before the code): handwriting in the browser build (`pnpm e2e`), on the T4 fake bridge plus `window.distill.ink`. The pen inserts
// `![[ink-<ULID>.excalidraw.md]]` at the cursor, opens a canvas (a dialog with Excalidraw and Distill's own tool bar), saves the Obsidian Excalidraw plugin's file into
// `<note>.assets/` and shows an SVG preview inline. Contract: test/T12-CONTRACT.md. Strokes are drawn with the mouse on the canvas; the saved files are the judges.
test.describe.configure({ timeout: 90_000 });

interface InkState { open: boolean; tool: string; color: string; elements: number; selected: number; saved: boolean; path: string | null; parses: number }
type S = Awaited<ReturnType<typeof baseState>> & { ink: InkState };
const state = (page: Page) => baseState(page) as Promise<S>;
const bar = (page: Page) => page.getByTestId("editor-toolbar");
const pen = (page: Page) => bar(page).getByRole("button", { name: "Draw with pen", exact: true });
const dialog = (page: Page) => page.getByTestId("ink-dialog");
const canvas = (page: Page) => page.getByTestId("ink-canvas");
const preview = (page: Page) => editor(page).getByTestId("ink-preview");
const text = async (f: ReturnType<typeof fake4>, p: string) => (await f.text(LOCAL.id, p)) ?? "";

async function boot(page: Page, o: { ink?: boolean; seed?: ReturnType<typeof t12Seed> } = {}) {
  await page.addInitScript(installFakeBridge4, o.seed ?? t12Seed());
  if (o.ink !== false) await page.addInitScript(installT12);
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
  return { f: fake4(page) };
}
async function drawNote(page: Page) {
  await openNote(page, LOCAL.id, DRAW_NOTE);
}
async function cursorBetween(page: Page, before: string, after: string) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(before + after);
  for (let i = 0; i < after.length; i++) await page.keyboard.press("ArrowLeft");
}
const assetFiles = async (f: ReturnType<typeof fake4>, note: string) => (await f.paths(LOCAL.id)).filter((p) => p.startsWith(`${assetsOf(note)}/`)).sort();
const inkFileOf = async (f: ReturnType<typeof fake4>, note: string) => (await assetFiles(f, note)).find((p) => p.endsWith(".excalidraw.md"));
/** Drag a stroke inside the canvas, `pts` as fractions of its box (the lower part, clear of Excalidraw's own chrome). */
async function stroke(page: Page, pts: [number, number][]) {
  const b = (await canvas(page).boundingBox())!;
  const at = ([fx, fy]: [number, number]) => ({ x: b.x + b.width * fx, y: b.y + b.height * (0.45 + 0.5 * fy) });
  await page.mouse.move(at(pts[0]!).x, at(pts[0]!).y);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(at(p).x, at(p).y, { steps: 6 });
  await page.mouse.up();
}
const line = (y: number, x0 = 0.2, x1 = 0.6): [number, number][] => [[x0, y], [(x0 + x1) / 2, y + 0.02], [x1, y]];
async function tool(page: Page, name: string) {
  await dialog(page).getByTestId(`ink-tool-${name}`).click();
  await expect(dialog(page).getByTestId(`ink-tool-${name}`)).toHaveAttribute("aria-pressed", "true");
}
async function done(page: Page) {
  await dialog(page).getByTestId("ink-close").click();
  await expect(dialog(page)).toHaveCount(0);
}
const elementsLive = (page: Page) => state(page).then((s) => s.ink.elements);
async function newInk(page: Page, f: ReturnType<typeof fake4>) {
  await pen(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect.poll(() => inkFileOf(f, DRAW_NOTE)).toBeTruthy();
  return (await inkFileOf(f, DRAW_NOTE))!;
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the pen button (T12-1)", () => {
  test("with a bridge that declares ink and a saved note it is enabled; the older fakes keep it disabled, with a reason", async ({ page }) => {
    await boot(page);
    await drawNote(page);
    await expect(pen(page)).toBeEnabled();
    const p2 = await page.context().newPage();
    await p2.addInitScript(installFakeBridge4, t12Seed()); // no ink member: T5's and T9's tests rely on a disabled pen
    await p2.goto("/");
    await p2.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
    await openNote(p2, LOCAL.id, DRAW_NOTE);
    await expect(pen(p2)).toBeDisabled();
    await expect(pen(p2)).toHaveAttribute("title", /pen|ink|not available/i);
  });
  test("a note that has no file yet: disabled, with a reason; the toolbar's other buttons are unchanged", async ({ page }) => {
    await boot(page);
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await expect(pen(page)).toBeDisabled();
    await expect(pen(page)).toHaveAttribute("title", /save|no file|empty/i);
    await expect(bar(page).getByRole("button", { name: "Record audio", exact: true })).toBeDisabled();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("drawing and saving (T12-1, T12-3)", () => {
  test("the pen inserts the embed at the cursor and an empty drawing in .assets/, and opens the canvas; the note changes only by that line", async ({ page }) => {
    const { f } = await boot(page);
    await drawNote(page);
    const before = await text(f, DRAW_NOTE);
    await cursorBetween(page, "Start-", "-End");
    await pen(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute("role", "dialog");
    await expect.poll(() => inkFileOf(f, DRAW_NOTE)).toBeTruthy();
    const file = (await inkFileOf(f, DRAW_NOTE))!;
    const name = file.split("/").pop()!;
    expect(name).toMatch(/^ink-[0-9A-HJKMNP-TV-Z]{26}\.excalidraw\.md$/);
    const embed = `![[${name}]]`;
    await expect.poll(async () => bodyOf(await text(f, DRAW_NOTE)), { timeout: 5000 }).toBe(`${bodyOf(before)}Start-${embed}-End`);
    expect(sceneOf(await text(f, file)).elements).toEqual([]);
    expect(await text(f, file)).toMatch(/excalidraw-plugin: parsed/);
    expect((await state(page)).ink).toMatchObject({ open: true, elements: 0, path: file });
    for (const t of ["select", "type", "pen", "highlighter", "eraser", "lasso", "shape"]) await expect(dialog(page).getByTestId(`ink-tool-${t}`)).toBeVisible();
    for (const c of ["Black", "Slate", "Red", "Cobalt"]) await expect(dialog(page).getByRole("button", { name: c, exact: true })).toBeVisible();
  });

  test("two pen strokes, Done: ink-*.excalidraw.md in .assets/ with two freedraw elements, an SVG preview beside it, the preview inline; the note is unchanged by the drawing", async ({ page }) => {
    const { f } = await boot(page);
    await drawNote(page);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    const file = await newInk(page, f);
    await expect.poll(async () => (await text(f, DRAW_NOTE)).includes(file.split("/").pop()!), { timeout: 5000 }).toBe(true);
    const noteAfterInsert = await text(f, DRAW_NOTE);
    await tool(page, "pen");
    await stroke(page, line(0.1));
    await stroke(page, line(0.4));
    await expect.poll(() => elementsLive(page)).toBe(2);
    await done(page);
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length, { timeout: 5000 }).toBe(2);
    const scene = sceneOf(await text(f, file));
    expect(scene.type).toBe("excalidraw");
    expect(scene.elements.map((e) => e.type)).toEqual(["freedraw", "freedraw"]);
    expect(new Set(scene.elements.map((e) => e.id)).size).toBe(2);
    expect((scene.elements[0]!.points as unknown[]).length).toBeGreaterThan(1);
    const svg = file.replace(/\.md$/, ".svg");
    await expect.poll(() => f.has(LOCAL.id, svg), { timeout: 5000 }).toBe(true);
    expect(await text(f, svg)).toMatch(/<svg[\s>]/);
    expect((await text(f, svg)).match(/<path/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    await expect(preview(page)).toBeVisible();
    await expect(preview(page).locator("img")).toHaveCount(1);
    expect(await preview(page).locator("img").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    expect(await text(f, DRAW_NOTE)).toBe(noteAfterInsert); // drawing never touches the note again
    expect((await assetFiles(f, DRAW_NOTE)).sort()).toEqual([file, svg].sort());
  });

  test("a click on the preview opens the canvas again with the same elements, editable; a second save keeps the element ids", async ({ page }) => {
    const { f } = await boot(page);
    await drawNote(page);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    const file = await newInk(page, f);
    await tool(page, "pen");
    await stroke(page, line(0.1));
    await stroke(page, line(0.4));
    await done(page);
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length).toBe(2);
    const first = sceneOf(await text(f, file)).elements;
    await preview(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect.poll(async () => (await state(page)).ink).toMatchObject({ open: true, elements: 2, path: file });
    await tool(page, "pen");
    await stroke(page, line(0.7));
    await expect.poll(() => elementsLive(page)).toBe(3);
    await done(page);
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length, { timeout: 5000 }).toBe(3);
    const second = sceneOf(await text(f, file)).elements;
    expect(second.slice(0, 2).map((e) => e.id)).toEqual(first.map((e) => e.id));
    expect(second.slice(0, 2)).toEqual(first); // untouched elements are byte-for-byte the same objects
    expect(new Set(second.map((e) => e.id)).size).toBe(3);
  });

  test("Escape saves and closes like Done; the status says Saved", async ({ page }) => {
    const { f } = await boot(page);
    await drawNote(page);
    await editor(page).click();
    const file = await newInk(page, f);
    await tool(page, "pen");
    await stroke(page, line(0.2));
    await expect(dialog(page).getByTestId("ink-status")).toHaveText(/Saved/i, { timeout: 5000 });
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    expect(sceneOf(await text(f, file)).elements).toHaveLength(1);
  });

  test("the file is the plugin's layout: front matter key, Text Elements, Drawing with a json block that parses to a valid scene (T12 format check)", async ({ page }) => {
    const { f } = await boot(page);
    await drawNote(page);
    await editor(page).click();
    const file = await newInk(page, f);
    await tool(page, "type");
    const b = (await canvas(page).boundingBox())!;
    await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.7);
    await page.keyboard.type("pinch 3/8 in");
    await page.keyboard.press("Escape");
    await tool(page, "pen");
    await stroke(page, line(0.3));
    await done(page);
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length, { timeout: 5000 }).toBe(2);
    const t = await text(f, file);
    expect(t).toMatch(/^---\n+excalidraw-plugin: parsed\n/);
    expect(t).toContain("# Excalidraw Data");
    expect(t).toContain("## Text Elements");
    expect(t).toMatch(/\n%%\n## Drawing\n```json\n/);
    const scene = sceneOf(t);
    const textEl = scene.elements.find((e) => e.type === "text")!;
    expect(textEl.text).toBe("pinch 3/8 in");
    expect(t).toContain(`pinch 3/8 in ^${textEl.id}`);
    for (const e of scene.elements) for (const k of ["id", "type", "x", "y", "width", "height"]) expect(e, k).toHaveProperty(k);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the tools (T12-1)", () => {
  async function open(page: Page) {
    const { f } = await boot(page);
    await drawNote(page);
    await editor(page).click();
    const file = await newInk(page, f);
    return { f, file };
  }
  const saved = async (f: ReturnType<typeof fake4>, file: string, n: number) => {
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length, { timeout: 5000 }).toBe(n);
    return sceneOf(await text(f, file)).elements;
  };

  test("pen: a thin, opaque freedraw stroke in the chosen ink; Red, Cobalt, Slate and Black set the colour", async ({ page }) => {
    const { f, file } = await open(page);
    await tool(page, "pen");
    await stroke(page, line(0.1));
    await dialog(page).getByRole("button", { name: "Red", exact: true }).click();
    await stroke(page, line(0.3));
    await dialog(page).getByRole("button", { name: "Cobalt", exact: true }).click();
    await stroke(page, line(0.5));
    await dialog(page).getByRole("button", { name: "Slate", exact: true }).click();
    await stroke(page, line(0.7));
    await done(page);
    const els = await saved(f, file, 4);
    expect(els.map((e) => String(e.strokeColor).toUpperCase())).toEqual(["#0B0B0A", "#CC0414", "#345CC4", "#5C7474"]);
    for (const e of els) {
      expect(e.type).toBe("freedraw");
      expect(e.opacity).toBe(100);
      expect(e.strokeWidth as number).toBeGreaterThanOrEqual(1);
      expect(e.strokeWidth as number).toBeLessThanOrEqual(4);
    }
  });
  test("highlighter: a wide, see-through freedraw stroke (A: width 8 or more, opacity 50 or less)", async ({ page }) => {
    const { f, file } = await open(page);
    await tool(page, "highlighter");
    await stroke(page, line(0.2));
    await done(page);
    const [e] = await saved(f, file, 1);
    expect(e!.type).toBe("freedraw");
    expect(e!.strokeWidth as number).toBeGreaterThanOrEqual(8);
    expect(e!.opacity as number).toBeLessThanOrEqual(50);
  });
  test("eraser: dragging across a stroke removes it; the other stays, and the removed one is not in the file", async ({ page }) => {
    const { f, file } = await open(page);
    await tool(page, "pen");
    await stroke(page, line(0.1));
    await stroke(page, line(0.6));
    await expect.poll(() => elementsLive(page)).toBe(2);
    await tool(page, "eraser");
    await stroke(page, [[0.4, 0.1], [0.4, 0.14]]);
    await expect.poll(() => elementsLive(page)).toBe(1);
    await done(page);
    const els = await saved(f, file, 1);
    expect(els[0]!.isDeleted).not.toBe(true);
  });
  test("lasso: a loop around a stroke selects it, Delete removes it", async ({ page }) => {
    const { f, file } = await open(page);
    await tool(page, "pen");
    await stroke(page, line(0.1));
    await stroke(page, line(0.7, 0.2, 0.4));
    await expect.poll(() => elementsLive(page)).toBe(2);
    await tool(page, "lasso");
    await stroke(page, [[0.1, 0.0], [0.7, 0.0], [0.7, 0.2], [0.1, 0.2], [0.1, 0.0]]);
    await expect.poll(async () => (await state(page)).ink.selected).toBe(1);
    await page.keyboard.press("Delete");
    await expect.poll(() => elementsLive(page)).toBe(1);
    await done(page);
    await saved(f, file, 1);
  });
  test("shapes: a drag makes a rectangle", async ({ page }) => {
    const { f, file } = await open(page);
    await tool(page, "shape");
    await stroke(page, [[0.2, 0.1], [0.5, 0.4]]);
    await done(page);
    const [e] = await saved(f, file, 1);
    expect(e!.type).toBe("rectangle");
    expect(e!.width as number).toBeGreaterThan(20);
  });
  test("select: a click on a stroke selects it and a drag moves it; its id stays", async ({ page }) => {
    const { f, file } = await open(page);
    await tool(page, "pen");
    await stroke(page, line(0.3));
    await done(page);
    const [first] = await saved(f, file, 1);
    await preview(page).click();
    await tool(page, "select");
    await stroke(page, [[0.4, 0.31], [0.4, 0.5]]);
    await done(page);
    await expect.poll(async () => (sceneOf(await text(f, file)).elements[0]!.y as number) !== (first!.y as number), { timeout: 5000 }).toBe(true);
    expect(sceneOf(await text(f, file)).elements[0]!.id).toBe(first!.id);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the pen's own input (T12-4)", () => {
  async function penDown(page: Page) {
    const { f } = await boot(page);
    await drawNote(page);
    await editor(page).click();
    const file = await newInk(page, f);
    await tool(page, "pen");
    return { f, file };
  }
  /** Synthetic pointer events with the given type and pressure on the interactive canvas (what a tablet sends). */
  const pointer = (page: Page, steps: { type: "pointerdown" | "pointermove" | "pointerup"; id: number; kind: "pen" | "touch"; fx: number; fy: number; pressure: number }[]) =>
    page.evaluate((list) => {
      const host = document.querySelector('[data-testid="ink-canvas"]') as HTMLElement;
      const target = (host.querySelector("canvas.interactive") ?? host.querySelector("canvas") ?? host) as HTMLElement;
      const r = host.getBoundingClientRect();
      for (const s of list) {
        const x = r.x + r.width * s.fx;
        const y = r.y + r.height * (0.45 + 0.5 * s.fy);
        target.dispatchEvent(new PointerEvent(s.type, { bubbles: true, cancelable: true, composed: true, pointerId: s.id, pointerType: s.kind, isPrimary: true, clientX: x, clientY: y, pressure: s.type === "pointerup" ? 0 : s.pressure, buttons: s.type === "pointerup" ? 0 : 1, button: 0 }));
      }
    }, steps);

  test("a stroke with pen pressure keeps it: simulatePressure off and different pressures along the stroke", async ({ page }) => {
    const { f, file } = await penDown(page);
    await pointer(page, [
      { type: "pointerdown", id: 7, kind: "pen", fx: 0.2, fy: 0.2, pressure: 0.2 },
      { type: "pointermove", id: 7, kind: "pen", fx: 0.3, fy: 0.22, pressure: 0.5 },
      { type: "pointermove", id: 7, kind: "pen", fx: 0.4, fy: 0.22, pressure: 0.9 },
      { type: "pointermove", id: 7, kind: "pen", fx: 0.5, fy: 0.2, pressure: 0.6 },
      { type: "pointerup", id: 7, kind: "pen", fx: 0.5, fy: 0.2, pressure: 0 },
    ]);
    await done(page);
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length, { timeout: 5000 }).toBe(1);
    const e = sceneOf(await text(f, file)).elements[0]!;
    expect(e.simulatePressure).toBe(false);
    expect(new Set(e.pressures as number[]).size).toBeGreaterThanOrEqual(2);
  });
  test("palm rejection: a touch that lands while the pen is down draws nothing; the pen's stroke is one element", async ({ page }) => {
    const { f, file } = await penDown(page);
    await pointer(page, [
      { type: "pointerdown", id: 7, kind: "pen", fx: 0.2, fy: 0.2, pressure: 0.5 },
      { type: "pointermove", id: 7, kind: "pen", fx: 0.3, fy: 0.22, pressure: 0.5 },
      { type: "pointerdown", id: 9, kind: "touch", fx: 0.6, fy: 0.6, pressure: 0.5 },
      { type: "pointermove", id: 9, kind: "touch", fx: 0.7, fy: 0.7, pressure: 0.5 },
      { type: "pointermove", id: 7, kind: "pen", fx: 0.4, fy: 0.22, pressure: 0.5 },
      { type: "pointerup", id: 9, kind: "touch", fx: 0.7, fy: 0.7, pressure: 0 },
      { type: "pointerup", id: 7, kind: "pen", fx: 0.5, fy: 0.2, pressure: 0 },
    ]);
    await done(page);
    await expect.poll(async () => sceneOf(await text(f, file)).elements.length, { timeout: 5000 }).toBe(1);
    expect(sceneOf(await text(f, file)).elements[0]!.type).toBe("freedraw");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe("files from the plugin (T12 format check, A)", () => {
  test("the plain fixture opens with its three elements, editable; closing without a change does not rewrite it", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, SKETCH_NOTE);
    const path = `${assetsOf(SKETCH_NOTE)}/${SKETCH_NAME}`;
    await expect(preview(page)).toBeVisible();
    await f.clearOps();
    await preview(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect.poll(async () => (await state(page)).ink).toMatchObject({ open: true, elements: 3, path });
    await page.waitForTimeout(1200);
    await done(page);
    expect(await text(f, path)).toBe(PLAIN_FILE);
    expect((await f.ops()).filter((o) => ["write", "create", "delete"].includes(o.op) && o.path === path)).toEqual([]);
  });
  test("the compressed fixture opens too; an edit keeps it compressed and keeps the ids", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, COMPRESSED_NOTE);
    const path = `${assetsOf(COMPRESSED_NOTE)}/${COMPRESSED_NAME}`;
    await preview(page).click();
    await expect.poll(async () => (await state(page)).ink).toMatchObject({ open: true, elements: 3 });
    await done(page);
    expect(await text(f, path)).toBe(COMPRESSED_FILE);
    await preview(page).click();
    await tool(page, "pen");
    await stroke(page, line(0.8));
    await done(page);
    await expect.poll(async () => (await text(f, path)) !== COMPRESSED_FILE, { timeout: 5000 }).toBe(true);
    const t = await text(f, path);
    expect(t).toContain("```compressed-json");
    expect(t).not.toContain("```json");
    // The ids of the original three are still the first three in the plain fixture's order: reopen and count.
    await preview(page).click();
    await expect.poll(async () => (await state(page)).ink.elements).toBe(4);
    await done(page);
    for (const id of FIXTURE_IDS) expect(PLAIN_FILE).toContain(id);
  });
  test("a drawing that cannot be read shows an error in the note, opens no canvas and the file is untouched; a missing file shows a placeholder", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, BROKEN_NOTE);
    await expect(editor(page).getByTestId("ink-error")).toBeVisible();
    await editor(page).getByTestId("ink-error").click();
    await page.waitForTimeout(500);
    await expect(dialog(page)).toHaveCount(0);
    expect(await text(f, `${assetsOf(BROKEN_NOTE)}/Broken.excalidraw.md`)).toBe(BROKEN_FILE);
    await openNote(page, LOCAL.id, MISSING_NOTE);
    await expect(editor(page).getByTestId("ink-missing")).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test("[T12] no request leaves the app for Excalidraw: no fonts, scripts or libraries from a CDN while drawing", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (/^https?:$/.test(u.protocol) && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) && !/(^|\.)(googleapis|gstatic)\.com$/.test(u.hostname)) outside.push(r.url());
  });
  const { f } = await boot(page);
  await drawNote(page);
  await editor(page).click();
  await newInk(page, f);
  await tool(page, "pen");
  await stroke(page, line(0.2));
  await tool(page, "type");
  const b = (await canvas(page).boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.8);
  await page.keyboard.type("text");
  await page.keyboard.press("Escape");
  await done(page);
  await page.waitForTimeout(500);
  expect(outside).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 (47d57438)
// ---------------------------------------------------------------------------------------------------------------------
test.describe("hostile drawings (review r1 must-fix 1)", () => {
  test("a compressed bomb and a drawing with too many elements are shown as ink-error with a reason, nothing opens, the file is untouched, and the page stays responsive", async ({ page }) => {
    const { INK_MAX_ELEMENTS, INK_MAX_JSON_CHARS } = inkCaps(); // the caps of src/ink/format.ts (review r1 must-fix 1)
    const seed = t12Seed();
    const files = seed.libraries.find((l) => l.id === LOCAL.id)!.files;
    const bombFile = PLAIN_WITH(LZ.compressToBase64("a".repeat(INK_MAX_JSON_CHARS + 1)));
    const manyFile = drawingFile(bigScene(INK_MAX_ELEMENTS + 1));
    files[BOMB_NOTE] = HOSTILE_NOTE_TEXT(BOMB_NAME);
    files[`${assetsOf(BOMB_NOTE)}/${BOMB_NAME}`] = bombFile;
    files[MANY_NOTE] = HOSTILE_NOTE_TEXT(MANY_NAME);
    files[`${assetsOf(MANY_NOTE)}/${MANY_NAME}`] = manyFile;
    const { f } = await boot(page, { seed });
    const h = t12(page);
    for (const [note, name, file, why] of [
      [BOMB_NOTE, BOMB_NAME, bombFile, /too large|size|limit/i],
      [MANY_NOTE, MANY_NAME, manyFile, /too many|elements/i],
    ] as const) {
      await h.clearLongTasks();
      await openNote(page, LOCAL.id, note);
      await expect(editor(page).getByTestId("ink-error")).toBeVisible({ timeout: 10_000 });
      await expect(editor(page).getByTestId("ink-error")).toContainText(why);
      await expect(preview(page)).toHaveCount(0);
      await editor(page).getByTestId("ink-error").click();
      await page.waitForTimeout(400);
      await expect(dialog(page)).toHaveCount(0);
      expect(await text(f, `${assetsOf(note)}/${name}`)).toBe(file);
      expect(Math.max(0, ...(await h.longTasks())), "the longest task while the note opened (ms)").toBeLessThan(1000);
      // The page still takes typing at once.
      await editor(page).click();
      await page.keyboard.type("ok");
      await expect.poll(async () => (await text(f, note)).includes("ok"), { timeout: 5000 }).toBe(true);
    }
  });
});
const PLAIN_WITH = (compressedBase64: string) => COMPRESSED_FILE.replace(/```compressed-json\n[^\n]+\n```/, `\`\`\`compressed-json\n${compressedBase64}\n\`\`\``);

test.describe("the Obsidian file around the drawing (review r1 must-fix 2)", () => {
  test("a drawing made by the plugin keeps its open-md key, tag, link prefix, paragraph, Element Links, Embedded Files and closing note when Distill saves a new stroke", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, OBSIDIAN_NOTE);
    const path = `${assetsOf(OBSIDIAN_NOTE)}/${OBSIDIAN_NAME}`;
    await preview(page).click();
    await expect.poll(async () => (await state(page)).ink).toMatchObject({ open: true, elements: 3 });
    await tool(page, "pen");
    await stroke(page, line(0.8));
    await done(page);
    await expect.poll(async () => (await text(f, path)) !== OBSIDIAN_FILE, { timeout: 5000 }).toBe(true);
    const t = await text(f, path);
    expect(sceneOf(t).elements).toHaveLength(4);
    for (const piece of [
      "excalidraw-open-md: true\n",
      'excalidraw-link-prefix: "link: "\n',
      "tags: [excalidraw, mine]\n",
      "My own paragraph before the data, with **bold** and a [[link]].\n",
      "## Element Links\nfixtureRect01: [[Site visit]]\n",
      "## Embedded Files\nabc123def456: [[pic.png]]\n",
      "\nA closing note that Obsidian keeps below the drawing.\n",
    ]) expect(t, piece).toContain(piece);
    // Everything before the Drawing block is the original's bytes (the text list is the same: the text element was not touched).
    expect(t.slice(0, t.indexOf("%%\n## Drawing"))).toBe(OBSIDIAN_FILE.slice(0, OBSIDIAN_FILE.indexOf("%%\n## Drawing")));
  });
});

test.describe("a view is cheap (review r1 should-fix 2)", () => {
  test("a note with an unchanged drawing and a cached SVG: opening and redrawing it parse the drawing once and write nothing", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, LOCAL.id, CACHED_NOTE);
    await expect(preview(page)).toBeVisible();
    await f.clearOps();
    // The note is drawn again and again: typing elsewhere in it, switching to another note and back.
    await editor(page).click({ position: { x: 30, y: 12 } }); // the title line, clear of the preview
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Control+End");
      await page.keyboard.type(`x${i}`);
      await page.waitForTimeout(150);
    }
    await openNote(page, LOCAL.id, DRAW_NOTE);
    await openNote(page, LOCAL.id, CACHED_NOTE);
    await expect(preview(page)).toBeVisible();
    await page.waitForTimeout(800);
    const svg = `${assetsOf(CACHED_NOTE)}/${CACHED_NAME.replace(/\.md$/, ".svg")}`;
    const drawing = `${assetsOf(CACHED_NOTE)}/${CACHED_NAME}`;
    expect((await f.ops()).filter((o) => o.path === svg || o.path === drawing)).toEqual([]);
    expect((await state(page)).ink.parses, "the drawing was parsed once, not on every draw").toBe(1);
  });
  test("a drawing with no cached SVG gets one SVG, written once, not again on later views", async ({ page }) => {
    const { f } = await boot(page);
    const svg = `${assetsOf(SKETCH_NOTE)}/${SKETCH_NAME.replace(/\.md$/, ".svg")}`;
    await openNote(page, LOCAL.id, SKETCH_NOTE);
    await expect(preview(page)).toBeVisible();
    await expect.poll(() => f.has(LOCAL.id, svg), { timeout: 5000 }).toBe(true);
    await f.clearOps();
    await editor(page).click({ position: { x: 30, y: 12 } }); // the title line, clear of the preview
    await page.keyboard.press("Control+End");
    await page.keyboard.type("more");
    await openNote(page, LOCAL.id, DRAW_NOTE);
    await openNote(page, LOCAL.id, SKETCH_NOTE);
    await page.waitForTimeout(800);
    expect((await f.ops()).filter((o) => o.path === svg || o.path === `${assetsOf(SKETCH_NOTE)}/${SKETCH_NAME}`)).toEqual([]);
    expect((await state(page)).ink.parses).toBe(1);
    expect(await text(f, `${assetsOf(SKETCH_NOTE)}/${SKETCH_NAME}`)).toBe(PLAIN_FILE);
  });
});

test("[review r1 should-fix 3] the blob URLs of a note's previews are revoked when the note's tab closes", async ({ page }) => {
  await boot(page);
  const h = t12(page);
  await openNote(page, LOCAL.id, SKETCH_NOTE);
  await expect(preview(page)).toBeVisible();
  const { created } = await h.blobs();
  expect(created.length).toBeGreaterThanOrEqual(1);
  expect((await h.blobs()).revoked.filter((u) => created.includes(u))).toEqual([]); // still in use while the note is open
  await page.getByTestId("tab-close").first().click();
  await expect.poll(async () => (await h.blobs()).revoked.filter((u) => created.includes(u)).length, { timeout: 5000 }).toBe(created.length);
});

test("[review r1 should-fix 4] when the embed cannot be inserted because the tab closed, no empty drawing file is left behind and no canvas opens", async ({ page }) => {
  const { f } = await boot(page);
  const h = t12(page);
  await drawNote(page);
  await editor(page).click();
  const before = await text(f, DRAW_NOTE);
  await h.holdCreate();
  await pen(page).click(); // the drawing file's create waits
  await page.getByTestId("tab-close").first().click();
  await expect(editor(page)).toHaveCount(0);
  await h.releaseCreate();
  await page.waitForTimeout(1200);
  await expect(dialog(page)).toHaveCount(0);
  expect((await f.paths(LOCAL.id)).filter((p) => p.startsWith(`${assetsOf(DRAW_NOTE)}/`))).toEqual([]);
  expect(await text(f, DRAW_NOTE)).toBe(before);
});
