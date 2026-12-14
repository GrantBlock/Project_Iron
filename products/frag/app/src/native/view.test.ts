// T7 (Hrongar): the viewing area's capture with fakes: the request is checked, an image file is written as PNG, a PDF or
// Markdown file is captured from Frag's own window by the stage's rect, a page from a hidden page; all into Local/captures.
import { describe, expect, it, vi } from "vitest";
import { BAD_CAPTURE, createViewCapture, DEFAULT_PAGE_SIZE, NO_CAPTURE, readCaptureRequest } from "./view";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
function make(over: Partial<Parameters<typeof createViewCapture>[0]> = {}) {
  const written: [string, Uint8Array][] = [];
  const deps = {
    imageToPng: vi.fn(() => PNG),
    captureWindow: vi.fn(async () => PNG),
    capturePage: vi.fn(async () => PNG),
    fs: { mkdirSync: vi.fn(), writeFileSync: (p: string, d: Uint8Array) => void written.push([p, d]) },
    path: { join: (...p: string[]) => p.join("/") },
    userData: () => "/ud",
    now: () => new Date(2026, 11, 12, 10, 5, 7),
    ...over,
  };
  return { deps, written, view: createViewCapture(deps) };
}

describe("readCaptureRequest", () => {
  it("takes only kind, name, dataUrl, url and rect; never a screen, display or window source", () => {
    expect(readCaptureRequest({ kind: "file", name: "a.png", dataUrl: "data:image/png;base64,AAAA" })).toEqual({ kind: "file", name: "a.png", dataUrl: "data:image/png;base64,AAAA" });
    for (const extra of [{ sourceId: "screen:0" }, { display: 1 }, { windowId: 2 }]) expect(() => readCaptureRequest({ kind: "file", name: "a", rect: { x: 0, y: 0, width: 10, height: 10 }, ...extra })).toThrow(BAD_CAPTURE);
  });

  it("refuses a non-image data: URL, a non-http address, a broken rect, and a request with nothing to capture", () => {
    expect(() => readCaptureRequest({ kind: "file", name: "a", dataUrl: "data:text/html;base64,AAAA" })).toThrow();
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "not a url"]) expect(() => readCaptureRequest({ kind: "page", name: "x", url })).toThrow();
    expect(() => readCaptureRequest({ kind: "file", name: "a", rect: { x: 0, y: "0", width: 1, height: 1 } })).toThrow();
    expect(() => readCaptureRequest({ kind: "file", name: "a" })).toThrow();
    expect(() => readCaptureRequest({ kind: "page", name: "a" })).toThrow();
    expect(() => readCaptureRequest(null)).toThrow();
  });
});

describe("createViewCapture", () => {
  it("an image file is written as PNG into Local/captures", async () => {
    const m = make();
    const r = await m.view.capture({ kind: "file", name: "a.png", dataUrl: "data:image/png;base64,AAAA" });
    expect(r.path).toMatch(/^\/ud\/Local\/captures\/view-20261212-100507-\d+\.png$/);
    expect(r.dataUrl).toBe(`data:image/png;base64,${Buffer.from(PNG).toString("base64")}`);
    expect(m.written).toEqual([[r.path, PNG]]);
    expect(m.deps.captureWindow).not.toHaveBeenCalled();
  });

  it("a PDF or Markdown file: capturePage of the stage's rect in Frag's window", async () => {
    const m = make();
    await m.view.capture({ kind: "file", name: "m.pdf", rect: { x: 10.4, y: 50, width: 800, height: 600 } });
    expect(m.deps.captureWindow).toHaveBeenCalledWith({ x: 10, y: 50, width: 800, height: 600 });
  });

  it("a web page: a hidden page of the stage's size (or the default) loads the address", async () => {
    const m = make();
    await m.view.capture({ kind: "page", name: "example.com", url: "https://example.com/x", rect: { x: 0, y: 0, width: 900, height: 700 } });
    expect(m.deps.capturePage).toHaveBeenCalledWith("https://example.com/x", { width: 900, height: 700 });
    await m.view.capture({ kind: "page", name: "example.com", url: "https://example.com/x", rect: { x: 0, y: 0, width: 0, height: 0 } });
    expect(m.deps.capturePage).toHaveBeenLastCalledWith("https://example.com/x", DEFAULT_PAGE_SIZE);
  });

  it("a capture that fails or is empty rejects with a plain message and writes nothing", async () => {
    const m = make({ captureWindow: vi.fn(async () => null), imageToPng: vi.fn(() => null), capturePage: vi.fn(async () => Promise.reject(new Error("ERR_NAME_NOT_RESOLVED"))) });
    await expect(m.view.capture({ kind: "file", name: "m.md", rect: { x: 0, y: 0, width: 5, height: 5 } })).rejects.toThrow(NO_CAPTURE);
    await expect(m.view.capture({ kind: "file", name: "b.png", dataUrl: "data:image/png;base64,AAAA" })).rejects.toThrow(/b\.png/);
    await expect(m.view.capture({ kind: "page", name: "nope.test", url: "https://nope.test/" })).rejects.toThrow(/nope\.test/);
    expect(m.written).toEqual([]);
  });
});
