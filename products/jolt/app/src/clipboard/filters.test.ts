// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { Clip } from "../contract";
import { NO_FILTERS, TYPE_FILTERS, clipApps, clipDevices, clipKind, filterClips, isCode, newestFirst } from "./filters";

// T6 acceptance (Lydia, written before the code): the pure filter logic of the Clipboard panel (README "Prototype layout":
// All / Text / Images / Code; SPEC screen 3: device and app filters; ticket T6 item 1: Code = text detected as code, or
// markdown with fences, A). Contract: test/T6-CONTRACT.md section 5 "src/clipboard/filters.ts". Synthetic data only.

const HASH = "0".repeat(64);
let n = 0;
function clip(o: Partial<Clip> & { content?: string } = {}): Clip {
  n += 1;
  const content = o.content;
  return {
    id: `c${n}`,
    deviceId: "dev-1",
    sourceApp: "other-app",
    capturedAt: "2026-12-13T10:00:00.000Z",
    type: "text",
    preview: content ?? "",
    size: content?.length ?? 0,
    sha256: HASH,
    filter: { status: "clean" },
    ...o,
  };
}
const masked = (o: Partial<Clip> = {}): Clip => clip({ filter: { status: "masked", reason: "secret-pattern", rule: "some-rule" }, preview: "", ...o });
const blocked = (o: Partial<Clip> = {}): Clip => clip({ filter: { status: "blocked", reason: "os-private" }, preview: "", ...o });
const ids = (cs: Clip[]): string[] => cs.map((c) => c.id);

describe("TYPE_FILTERS and NO_FILTERS", () => {
  it("lists All, Text, Images, Code in this order (README: All/Text/Images/Code)", () => {
    expect([...TYPE_FILTERS]).toEqual(["all", "text", "images", "code"]);
  });
  it("starts with every filter open", () => {
    expect(NO_FILTERS).toEqual({ type: "all", deviceId: null, app: null });
  });
});

describe("isCode (A: two signals, or a fence)", () => {
  const code = (content: string, type: Clip["type"] = "text"): boolean => isCode(clip({ type, content }));

  it("is true for the prototype's code clip", () => {
    expect(code('const accept = host === "frag" ? ["image/*"] : ["text/markdown", "image/png"];')).toBe(true);
  });
  it("is true for a JavaScript function over several lines", () => {
    expect(code("function add(a, b) {\n  return a + b;\n}")).toBe(true);
  });
  it("is true for an SQL statement", () => {
    expect(code("SELECT * FROM jobs WHERE id = 3;")).toBe(true);
  });
  it("is true for Python", () => {
    expect(code("def run(x):\n    return x * 2")).toBe(true);
  });
  it("is true for an import line", () => {
    expect(code('import { x } from "y";')).toBe(true);
  });
  it("is true for an if with operators and a call", () => {
    expect(code("if (a && b) { go(); }")).toBe(true);
  });
  it("is true for markdown with a fenced block (``` or ~~~), and for text with one", () => {
    expect(code("# Notes\n\n```ts\nlet a = 1\n```", "markdown")).toBe(true);
    expect(code("Notes\n~~~\nrun it\n~~~", "markdown")).toBe(true);
    expect(code("```\nanything\n```", "text")).toBe(true);
  });

  it("is false for a shell command, a colour, an address and prose", () => {
    expect(code("tailscale up --login-server https://netting.home:443")).toBe(false);
    expect(code("Jolt flame #E25822")).toBe(false);
    expect(code("100.64.0.3  shop-pc")).toBe(false);
    expect(code("Frag Add photo should open Jolt filtered to images, Shared first")).toBe(false);
    expect(code("headscale nodes list")).toBe(false);
  });
  it("is false for prose that merely contains keywords or punctuation", () => {
    expect(code("Please return the import form (see below).")).toBe(false);
    expect(code("Call me (tomorrow); thanks.")).toBe(false);
  });
  it("needs two signals: one alone is not enough", () => {
    expect(code("Meeting notes {draft}")).toBe(false); // ends with a brace only
    expect(code("call foo(bar) later")).toBe(false); // a call only
  });
  it("is false for markdown without a fence, also with inline code or a fence that is not at the line start", () => {
    expect(code("## Picker rules\n- Collide Recent: md and snips\n- Frag Add photo: images only", "markdown")).toBe(false);
    expect(code("Use `git status` first", "markdown")).toBe(false);
    expect(code("Put ``` around code in markdown", "markdown")).toBe(false);
  });
  it("is false for empty or blank text, and for a clean clip without content", () => {
    expect(code("")).toBe(false);
    expect(code("  \n \t")).toBe(false);
    expect(isCode(clip({ type: "text" }))).toBe(false);
  });
  it("is false for images, snips and files, and for masked or blocked clips", () => {
    expect(isCode(clip({ type: "image" }))).toBe(false);
    expect(isCode(clip({ type: "snip" }))).toBe(false);
    expect(isCode(clip({ type: "file" }))).toBe(false);
    expect(isCode(masked())).toBe(false);
    expect(isCode(blocked({ type: "markdown" }))).toBe(false);
  });
  it("never reads the preview: a stub is never code even if a buggy Agent sent code-like content", () => {
    const stub = masked({ content: "const a = 1;\nlet b = 2;" });
    expect(isCode(stub)).toBe(false);
  });
});

describe("clipKind (the one filter a clip belongs to)", () => {
  it("maps text and markdown to text, or to code when detected", () => {
    expect(clipKind(clip({ type: "text", content: "hello" }))).toBe("text");
    expect(clipKind(clip({ type: "markdown", content: "# Title\n- a" }))).toBe("text");
    expect(clipKind(clip({ type: "text", content: "SELECT 1;" }))).toBe("code");
    expect(clipKind(clip({ type: "markdown", content: "```\nx\n```" }))).toBe("code");
  });
  it("maps image and snip to image, file to file", () => {
    expect(clipKind(clip({ type: "image" }))).toBe("image");
    expect(clipKind(clip({ type: "snip" }))).toBe("image");
    expect(clipKind(clip({ type: "file" }))).toBe("file");
  });
  it("keeps a stub's type: a masked text stub is text, a blocked image stub is an image", () => {
    expect(clipKind(masked({ type: "text" }))).toBe("text");
    expect(clipKind(blocked({ type: "image" }))).toBe("image");
    expect(clipKind(blocked({ type: "markdown" }))).toBe("text");
  });
});

describe("filterClips", () => {
  const text = clip({ type: "text", content: "hello", deviceId: "dev-1", sourceApp: "claude-app" });
  const md = clip({ type: "markdown", content: "## Title\n- a", deviceId: "dev-2", sourceApp: "claude-code" });
  const fenced = clip({ type: "markdown", content: "```\nls\n```", deviceId: "dev-2", sourceApp: "claude-code" });
  const sql = clip({ type: "text", content: "SELECT * FROM jobs;", deviceId: "dev-1", sourceApp: "other-app" });
  const img = clip({ type: "image", deviceId: "dev-3", sourceApp: "other-app" });
  const snip = clip({ type: "snip", deviceId: "dev-1", sourceApp: "shatter" });
  const file = clip({ type: "file", deviceId: "dev-3", sourceApp: "other-app" });
  const maskedText = masked({ type: "text", deviceId: "dev-1", sourceApp: "other-app" });
  const blockedImg = blocked({ type: "image", deviceId: "dev-2", sourceApp: "other-app" });
  const all = [text, md, fenced, sql, img, snip, file, maskedText, blockedImg];

  it("All keeps everything in the given order", () => {
    expect(ids(filterClips(all, NO_FILTERS))).toEqual(ids(all));
  });
  it("Text keeps text and unfenced markdown, and masked text stubs (not code, images, files)", () => {
    expect(ids(filterClips(all, { ...NO_FILTERS, type: "text" }))).toEqual(ids([text, md, maskedText]));
  });
  it("Images keeps images and snips, with their stubs", () => {
    expect(ids(filterClips(all, { ...NO_FILTERS, type: "images" }))).toEqual(ids([img, snip, blockedImg]));
  });
  it("Code keeps detected code and fenced markdown, never a stub", () => {
    expect(ids(filterClips(all, { ...NO_FILTERS, type: "code" }))).toEqual(ids([fenced, sql]));
  });
  it("a file clip shows under All only", () => {
    for (const type of ["text", "images", "code"] as const) expect(ids(filterClips(all, { ...NO_FILTERS, type }))).not.toContain(file.id);
  });
  it("narrows by device id", () => {
    expect(ids(filterClips(all, { ...NO_FILTERS, deviceId: "dev-2" }))).toEqual(ids([md, fenced, blockedImg]));
    expect(ids(filterClips(all, { ...NO_FILTERS, deviceId: "dev-9" }))).toEqual([]);
  });
  it("narrows by app", () => {
    expect(ids(filterClips(all, { ...NO_FILTERS, app: "claude-code" }))).toEqual(ids([md, fenced]));
    expect(ids(filterClips(all, { ...NO_FILTERS, app: "hoard" }))).toEqual([]);
  });
  it("combines type, device and app (all must match)", () => {
    expect(ids(filterClips(all, { type: "text", deviceId: "dev-1", app: "other-app" }))).toEqual(ids([maskedText]));
    expect(ids(filterClips(all, { type: "code", deviceId: "dev-1", app: "other-app" }))).toEqual(ids([sql]));
    expect(ids(filterClips(all, { type: "images", deviceId: "dev-3", app: "shatter" }))).toEqual([]);
  });
  it("does not change its input and returns a new array", () => {
    const copy = [...all];
    const out = filterClips(all, NO_FILTERS);
    expect(all).toEqual(copy);
    expect(out).not.toBe(all);
  });
  it("handles an empty list", () => {
    expect(filterClips([], { type: "code", deviceId: "dev-1", app: "hoard" })).toEqual([]);
  });
});

describe("newestFirst", () => {
  it("sorts by capturedAt, newest first, whatever the arrival order", () => {
    const a = clip({ capturedAt: "2026-12-13T09:00:00.000Z" });
    const b = clip({ capturedAt: "2026-12-13T11:00:00.000Z" });
    const c = clip({ capturedAt: "2026-12-13T10:00:00.000Z" });
    expect(ids(newestFirst([a, b, c]))).toEqual(ids([b, c, a]));
  });
  it("compares instants, not strings: an offset date sorts by its UTC time", () => {
    const early = clip({ capturedAt: "2026-12-13T10:00:00+05:00" }); // 05:00 UTC
    const late = clip({ capturedAt: "2026-12-13T07:00:00.000Z" });
    expect(ids(newestFirst([early, late]))).toEqual(ids([late, early]));
  });
  it("keeps the given order for equal times and does not change its input", () => {
    const a = clip();
    const b = clip();
    const input = [a, b];
    expect(ids(newestFirst(input))).toEqual(ids([a, b]));
    expect(input).toEqual([a, b]);
  });
});

describe("clipDevices and clipApps (the options of the device and app filters)", () => {
  const list = [
    clip({ deviceId: "dev-2", sourceApp: "claude-code" }),
    clip({ deviceId: "dev-1", sourceApp: "other-app" }),
    clip({ deviceId: "dev-2", sourceApp: "other-app" }),
    masked({ deviceId: "dev-3", sourceApp: "shatter" }),
  ];
  it("lists each device id once, in order of first appearance, stubs included", () => {
    expect(clipDevices(list)).toEqual(["dev-2", "dev-1", "dev-3"]);
  });
  it("lists each app once, in order of first appearance", () => {
    expect(clipApps(list)).toEqual(["claude-code", "other-app", "shatter"]);
  });
  it("is empty for no clips", () => {
    expect(clipDevices([])).toEqual([]);
    expect(clipApps([])).toEqual([]);
  });
});
