// T8a (Lydia, written before the code): Collide's renderer-side Host API (packages/frag HostApi 1.0).
//
// ===================== THE CONTRACT (for Hrongar) =====================
// src/frag/host.ts:
//   export interface CollideHostDeps {
//     /** The page side of the main process: window.fragHost (electron/frag-preload.cjs). Pixels already saved in Frag/Local/captures. */
//     bridge: { capture(rect: Rect): Promise<{ path: string; dataUrl: string; width: number; height: number }> };
//     /** Collide's viewing area, as it is on screen now: the rect of data-testid="viewing-area" in CSS px, or null when it is not shown
//      *  (compact view, no window). A zero width or height counts as not shown. */
//     viewingRect: () => Rect | null;
//     /** Optional extra context of the front tab: { title?: string; detail?: string }. */
//     tab?: () => { title?: string; detail?: string };
//     /** webContents id of the editor window; default 0 (A: the page does not know it; the main process captures its own window). */
//     webContentsId?: number;
//     mountPanel?: (el: HTMLElement) => void;  unmountPanel?: () => void;     // called by mountPanel / unmountPanel
//   }
//   export function createCollideHost(deps: CollideHostDeps): HostApi
// Behaviour:
//   - apiVersion === HOST_API_VERSION; checkHost(host) === null; no mountPanelParts (Collide mounts the whole panel).
//   - ONE viewing area: { id: "collide", label: "Collide", webContentsId, rect: <viewingRect()> } while shown; [] while not shown.
//     activeViewingArea() === "collide" always.
//   - capture("collide") asks the bridge for exactly the viewing area's rect, each number rounded to an integer (x and y floor, width
//     and height ceil), never the window or the screen; the result is the bridge's { path, dataUrl, width, height } plus label "Collide".
//   - capture("collide", sub) takes a sub-rectangle given RELATIVE to the viewing area: the bridge gets it translated by the area's
//     x and y and clamped inside the area (nothing outside the viewing area can be asked for). A sub-rect with no part inside rejects.
//   - capture of another id rejects with a message containing "viewing area"; capture while not shown rejects with a message
//     containing "not showing" (and the bridge is not called). A bridge failure rejects with the bridge's own message.
//   - getContext("collide") -> { app: "Collide", area: "Collide", ...tab() }; another id throws an Error containing "viewing area".
//   - addToolbarButton(def) and registerHotkey(def) return a remover function (calling it twice is harmless); scope() returns null (A: no threads in Collide yet).
//   - mountPanel(el) / unmountPanel() call deps.mountPanel / deps.unmountPanel when given, and are harmless when not.
import { describe, expect, it, vi } from "vitest";
import { checkHost, HOST_API_VERSION, type Rect } from "../../../../../packages/frag";
import { createCollideHost, type CollideHostDeps } from "./host";

const AREA: Rect = { x: 200.4, y: 40.2, width: 799.2, height: 559.6 };
const CAPTURE = { path: "/ud/Frag/Local/captures/collide-20261212-101500.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 560 };

function make(over: Partial<CollideHostDeps> = {}) {
  const capture = vi.fn<(rect: Rect) => Promise<typeof CAPTURE>>(async () => CAPTURE);
  let rect: Rect | null = AREA;
  const deps: CollideHostDeps = { bridge: { capture }, viewingRect: () => rect, ...over };
  return { host: createCollideHost(deps), capture, setRect: (r: Rect | null) => void (rect = r) };
}

describe("Collide's host: shape", () => {
  it("is a complete Host API 1.0 host without mountPanelParts", () => {
    const { host } = make();
    expect(host.apiVersion).toBe(HOST_API_VERSION);
    expect(checkHost(host)).toBeNull();
    expect(host.mountPanelParts).toBeUndefined();
    expect(host.scope()).toBeNull();
  });

  it("has exactly one viewing area, Collide's, while it is shown", () => {
    const { host, setRect } = make({ webContentsId: 7 });
    expect(host.listViewingAreas()).toEqual([{ id: "collide", label: "Collide", webContentsId: 7, rect: AREA }]);
    expect(host.activeViewingArea()).toBe("collide");
    setRect({ ...AREA, width: 0 });
    expect(host.listViewingAreas()).toEqual([]);
    setRect(null);
    expect(host.listViewingAreas()).toEqual([]);
    expect(host.activeViewingArea()).toBe("collide");
  });

  it("getContext says Collide, with the front tab's details", () => {
    const { host } = make({ tab: () => ({ title: "snip-1", detail: "3 callouts" }) });
    expect(host.getContext("collide")).toEqual({ app: "Collide", area: "Collide", title: "snip-1", detail: "3 callouts" });
    expect(() => host.getContext("shatter")).toThrow(/viewing area/);
    expect(make().host.getContext("collide")).toEqual({ app: "Collide", area: "Collide" });
  });

  it("toolbar buttons and hotkeys come back with removers; mountPanel passes through", () => {
    const mount = vi.fn();
    const unmount = vi.fn();
    const { host } = make({ mountPanel: mount, unmountPanel: unmount });
    const remove = host.addToolbarButton({ id: "frag", label: "Frag", onClick: () => undefined });
    const removeKey = host.registerHotkey({ id: "frag", accelerator: "Ctrl+Shift+F", onPress: () => undefined });
    for (const r of [remove, removeKey]) {
      expect(typeof r).toBe("function");
      r();
      expect(() => r()).not.toThrow();
    }
    const el = document.createElement("div");
    host.mountPanel(el);
    host.unmountPanel();
    expect(mount).toHaveBeenCalledWith(el);
    expect(unmount).toHaveBeenCalledTimes(1);
    const bare = make().host;
    expect(() => {
      bare.mountPanel(el);
      bare.unmountPanel();
    }).not.toThrow();
  });
});

describe("Collide's host: capture takes only the viewing area", () => {
  it("asks the bridge for the viewing area's rect, rounded outward, and labels the result Collide", async () => {
    const { host, capture } = make();
    const shot = await host.capture("collide");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0]).toEqual({ x: 200, y: 40, width: 800, height: 560 });
    expect(shot).toEqual({ ...CAPTURE, label: "Collide" });
  });

  it("a sub-rectangle is relative to the viewing area and clamped inside it", async () => {
    const { host, capture } = make({ viewingRect: () => ({ x: 200, y: 0, width: 800, height: 600 }) });
    await host.capture("collide", { x: 10, y: 20, width: 100, height: 50 });
    expect(capture.mock.calls[0][0]).toEqual({ x: 210, y: 20, width: 100, height: 50 });
    await host.capture("collide", { x: 700, y: 500, width: 500, height: 500 });
    expect(capture.mock.calls[1][0]).toEqual({ x: 900, y: 500, width: 100, height: 100 });
    await expect(host.capture("collide", { x: 900, y: 0, width: 50, height: 50 })).rejects.toThrow();
    await expect(host.capture("collide", { x: -500, y: 0, width: 100, height: 50 })).rejects.toThrow();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("refuses another id and a viewing area that is not showing, without calling the bridge", async () => {
    const { host, capture, setRect } = make();
    await expect(host.capture("shatter")).rejects.toThrow(/viewing area/);
    setRect(null);
    await expect(host.capture("collide")).rejects.toThrow(/not showing/);
    setRect({ x: 0, y: 0, width: 0, height: 0 });
    await expect(host.capture("collide")).rejects.toThrow(/not showing/);
    expect(capture).not.toHaveBeenCalled();
  });

  it("passes the bridge's failure message on unchanged", async () => {
    const { host, capture } = make();
    capture.mockRejectedValueOnce(new Error("Frag could not capture Collide's window. Try again."));
    await expect(host.capture("collide")).rejects.toThrow("Frag could not capture Collide's window. Try again.");
  });
});
