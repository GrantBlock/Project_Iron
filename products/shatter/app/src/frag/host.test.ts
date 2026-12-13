// T8b (Lydia, written before the code): Shatter's renderer-side Host API (packages/frag HostApi 1.0), the Shatter adapter of
// products/frag/tickets/T8-host-adapters.md. The pattern is Collide's src/frag/host.ts; the differences are Shatter's: the viewing area is
// the ACTIVE web view or VNC canvas of the session in front, its label carries node:port, no capture while it is stale (VNC stream stale /
// the stale banner shows, Shatter D32) and no capture while "Pause capture" is on.
//
// ===================== THE CONTRACT (for Hrongar) =====================
// src/frag/host.ts:
//   export const SHATTER_AREA_ID = "shatter";
//   export interface ShatterView {
//     kind: "web" | "vnc";
//     /** Rect of the view's pixels in CSS px (web: the web view's box (.webwrap), VNC: [data-testid="vnc-view"]), or null when not shown. A zero side counts as not shown. */
//     rect: Rect | null;
//     /** node:port of the source (nodePortOf below); both set or both left out. */
//     node?: string;  port?: number;
//     /** The session's name: the label when there is no node:port (A). */
//     session: string;
//     /** The stale banner is up (web view stalled / VPN dropped / VNC stream stale). */
//     stale: boolean;
//     /** Optional title of what is shown (a shortcut's label). */
//     title?: string;
//   }
//   export interface ShatterHostDeps {
//     bridge: { capture(rect: Rect): Promise<{ path: string; dataUrl: string; width: number; height: number }> };   // window.fragHost
//     view: () => ShatterView | null;           // the session in front's open view, or null when it has none (or Settings is in front)
//     paused: () => boolean;                    // the "Pause capture" toggle
//     webContentsId?: number;                   // default 0 (A: the page does not know it; main captures its own window)
//     mountPanelParts?: (parts: PanelParts) => void;  mountPanel?: (el: HTMLElement) => void;  unmountPanel?: () => void;
//   }
//   export type ShatterHost = HostApi & { noPictureReason(): string | null };
//   export function createShatterHost(deps: ShatterHostDeps): ShatterHost
//   export function nodePortOf(view: { kind: "web" | "vnc"; url: string }): { node: string; port: number } | null
// Behaviour:
//   - apiVersion === HOST_API_VERSION; checkHost(host) === null; mountPanelParts IS a function (Shatter mounts parts, D-A12; it calls deps.mountPanelParts
//     with the same parts object, and is harmless when the dep is missing); scope() === null (A: threads are in memory in Run 1).
//   - ONE viewing area while the view is shown: { id: "shatter", label, webContentsId, rect }; [] when view() is null or its rect is not shown.
//     activeViewingArea() === "shatter" always. label = "Shatter · <node>:<port>" (a middle dot U+00B7 with a space each side), or
//     "Shatter · <session>" when the view has no node:port (A).
//   - capture("shatter"): the bridge gets exactly the view's rect rounded outward (x, y floor; width, height ceil); result = bridge result + label.
//     A sub-rect is relative to the view, translated and clamped inside it, exactly as in Collide's host.
//   - capture of another id rejects with a message containing "viewing area". No view / rect not shown: rejects "not showing". Stale view:
//     rejects with a message containing "stale". paused() true: rejects with a message containing "paused". In every refusal the bridge
//     is NOT called. A bridge failure rejects with the bridge's own message.
//   - getContext("shatter") -> { app: "Shatter", area: <label>, title?: view.title, detail: "VNC desktop" | "Web page" }; another id throws "viewing area".
//   - noPictureReason(): null when a capture can be taken; else ONE plain sentence for the user, which FragPanel shows when the question goes
//     without a picture: while paused it matches /paused/i; while the view is stale /stale/i; with no view (or not shown) /no .*view/i.
//     (paused wins when several apply.)  FragPanel calls this through its `noPicture` prop (FragSidebarParts.test.tsx).
//   - addToolbarButton / registerHotkey return removers (twice is harmless); mountPanel / unmountPanel pass through when given.
//   - nodePortOf: a VNC view's url is "node:port" -> { node, port }; a web view's url "http(s)://host:port/..." with an EXPLICIT port -> { node: host,
//     port }; no explicit port, a url that does not parse, or a VNC url without a port -> null (then the label uses the session name).
import { describe, expect, it, vi } from "vitest";
import { checkHost, HOST_API_VERSION, type PanelParts, type Rect } from "../../../../../packages/frag";
import { createShatterHost, nodePortOf, SHATTER_AREA_ID, type ShatterHostDeps, type ShatterView } from "./host";

const AREA: Rect = { x: 300.4, y: 48.2, width: 799.2, height: 559.6 };
const CAPTURE = { path: "/ud/Frag/Local/captures/shatter-20261212-101500.png", dataUrl: "data:image/png;base64,AAAA", width: 800, height: 560 };
const VNC: ShatterView = { kind: "vnc", rect: AREA, node: "pc-2", port: 5900, session: "Line 3", stale: false };

function make(over: { view?: ShatterView | null; paused?: boolean; deps?: Partial<ShatterHostDeps> } = {}) {
  const capture = vi.fn<(rect: Rect) => Promise<typeof CAPTURE>>(async () => CAPTURE);
  const state = { view: over.view === undefined ? VNC : over.view, paused: over.paused ?? false };
  const host = createShatterHost({ bridge: { capture }, view: () => state.view, paused: () => state.paused, ...over.deps });
  return { host, capture, state };
}

describe("Shatter's host: shape", () => {
  it("is a complete Host API 1.0 host that mounts parts (D-A12)", () => {
    const { host } = make();
    expect(SHATTER_AREA_ID).toBe("shatter");
    expect(host.apiVersion).toBe(HOST_API_VERSION);
    expect(checkHost(host)).toBeNull();
    expect(typeof host.mountPanelParts).toBe("function");
    expect(host.scope()).toBeNull();
  });

  it("mountPanelParts passes the parts on, and is harmless without the dependency", () => {
    const mountPanelParts = vi.fn();
    const parts: PanelParts = { header: document.createElement("div"), thread: document.createElement("div"), composer: document.createElement("div") };
    make({ deps: { mountPanelParts } }).host.mountPanelParts!(parts);
    expect(mountPanelParts).toHaveBeenCalledWith(parts);
    expect(() => make().host.mountPanelParts!(parts)).not.toThrow();
  });

  it("has one viewing area, the active view's, labelled with node:port, while it is shown", () => {
    const { host, state } = make({ deps: { webContentsId: 5 } });
    expect(host.listViewingAreas()).toEqual([{ id: "shatter", label: "Shatter · pc-2:5900", webContentsId: 5, rect: AREA }]);
    expect(host.activeViewingArea()).toBe("shatter");
    state.view = { ...VNC, rect: { ...AREA, height: 0 } };
    expect(host.listViewingAreas()).toEqual([]);
    state.view = { ...VNC, rect: null };
    expect(host.listViewingAreas()).toEqual([]);
    state.view = null;
    expect(host.listViewingAreas()).toEqual([]);
    expect(host.activeViewingArea()).toBe("shatter");
  });

  it("with no node:port the label carries the session's name", () => {
    const { host } = make({ view: { kind: "web", rect: AREA, session: "Line 3", stale: false } });
    expect(host.listViewingAreas()[0].label).toBe("Shatter · Line 3");
  });

  it("getContext says Shatter, the area's label and what is shown", () => {
    const { host, state } = make();
    expect(host.getContext("shatter")).toEqual({ app: "Shatter", area: "Shatter · pc-2:5900", detail: "VNC desktop" });
    state.view = { kind: "web", rect: AREA, node: "hmi", port: 8080, session: "Line 3", stale: false, title: "HMI overview" };
    expect(host.getContext("shatter")).toEqual({ app: "Shatter", area: "Shatter · hmi:8080", title: "HMI overview", detail: "Web page" });
    expect(() => host.getContext("collide")).toThrow(/viewing area/);
  });

  it("toolbar buttons and hotkeys come back with removers; mountPanel passes through", () => {
    const mount = vi.fn();
    const unmount = vi.fn();
    const { host } = make({ deps: { mountPanel: mount, unmountPanel: unmount } });
    for (const remove of [host.addToolbarButton({ id: "frag", label: "Frag", onClick: () => undefined }), host.registerHotkey({ id: "frag", accelerator: "Ctrl+Shift+F", onPress: () => undefined })]) {
      expect(typeof remove).toBe("function");
      remove();
      expect(() => remove()).not.toThrow();
    }
    const el = document.createElement("div");
    host.mountPanel(el);
    host.unmountPanel();
    expect(mount).toHaveBeenCalledWith(el);
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(() => {
      make().host.mountPanel(el);
      make().host.unmountPanel();
    }).not.toThrow();
  });
});

describe("Shatter's host: capture takes only the active viewing area", () => {
  it("asks the bridge for the view's rect, rounded outward, and labels the result", async () => {
    const { host, capture } = make();
    const shot = await host.capture("shatter");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0]).toEqual({ x: 300, y: 48, width: 800, height: 560 });
    expect(shot).toEqual({ ...CAPTURE, label: "Shatter · pc-2:5900" });
  });

  it("a sub-rectangle is relative to the view and clamped inside it", async () => {
    const { host, capture } = make({ view: { ...VNC, rect: { x: 300, y: 50, width: 800, height: 600 } } });
    await host.capture("shatter", { x: 10, y: 20, width: 100, height: 50 });
    expect(capture.mock.calls[0][0]).toEqual({ x: 310, y: 70, width: 100, height: 50 });
    await host.capture("shatter", { x: 700, y: 500, width: 500, height: 500 });
    expect(capture.mock.calls[1][0]).toEqual({ x: 1000, y: 550, width: 100, height: 100 });
    await expect(host.capture("shatter", { x: 900, y: 0, width: 50, height: 50 })).rejects.toThrow();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("refuses another id, and a view that is not showing, without calling the bridge", async () => {
    const { host, capture, state } = make();
    await expect(host.capture("collide")).rejects.toThrow(/viewing area/);
    state.view = null;
    await expect(host.capture("shatter")).rejects.toThrow(/not showing/);
    state.view = { ...VNC, rect: { x: 0, y: 0, width: 0, height: 0 } };
    await expect(host.capture("shatter")).rejects.toThrow(/not showing/);
    expect(capture).not.toHaveBeenCalled();
  });

  it("no capture while the stream is stale (D32): the stale view is refused with a message that says so", async () => {
    const { host, capture, state } = make();
    state.view = { ...VNC, stale: true };
    await expect(host.capture("shatter")).rejects.toThrow(/stale/i);
    state.view = { kind: "web", rect: AREA, session: "Line 3", stale: true };
    await expect(host.capture("shatter")).rejects.toThrow(/stale/i);
    expect(capture).not.toHaveBeenCalled();
    state.view = { ...VNC, stale: false };
    await host.capture("shatter");
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("no capture while Pause capture is on, and capture works again when it is off", async () => {
    const { host, capture, state } = make({ paused: true });
    await expect(host.capture("shatter")).rejects.toThrow(/paused/i);
    expect(capture).not.toHaveBeenCalled();
    state.paused = false;
    await host.capture("shatter");
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("passes the bridge's failure message on unchanged", async () => {
    const { host, capture } = make();
    capture.mockRejectedValueOnce(new Error("Frag could not capture Shatter's window. Try again."));
    await expect(host.capture("shatter")).rejects.toThrow("Frag could not capture Shatter's window. Try again.");
  });
});

describe("Shatter's host: noPictureReason", () => {
  it("is null when a picture can be taken", () => {
    expect(make().host.noPictureReason()).toBeNull();
  });

  it("says Pause capture is on", () => {
    expect(make({ paused: true }).host.noPictureReason()).toMatch(/paused/i);
  });

  it("says the stream is stale, for a VNC view and for a web view", () => {
    expect(make({ view: { ...VNC, stale: true } }).host.noPictureReason()).toMatch(/stale/i);
    expect(make({ view: { kind: "web", rect: AREA, session: "S", stale: true } }).host.noPictureReason()).toMatch(/stale/i);
  });

  it("says there is no view to look at when none is open or shown", () => {
    expect(make({ view: null }).host.noPictureReason()).toMatch(/no .*view/i);
    expect(make({ view: { ...VNC, rect: null } }).host.noPictureReason()).toMatch(/no .*view/i);
  });

  it("paused wins when several reasons apply, and every reason is one plain sentence", () => {
    const both = make({ paused: true, view: { ...VNC, stale: true } }).host.noPictureReason()!;
    expect(both).toMatch(/paused/i);
    for (const r of [both, make({ view: { ...VNC, stale: true } }).host.noPictureReason()!, make({ view: null }).host.noPictureReason()!]) {
      expect(r.length).toBeGreaterThan(10);
      expect(r).not.toMatch(/\n/);
    }
  });
});

describe("nodePortOf", () => {
  it.each([
    [{ kind: "vnc", url: "pc-2:5900" }, { node: "pc-2", port: 5900 }],
    [{ kind: "vnc", url: "100.64.0.7:5901" }, { node: "100.64.0.7", port: 5901 }],
    [{ kind: "web", url: "http://127.0.0.1:34567/panel.html" }, { node: "127.0.0.1", port: 34567 }],
    [{ kind: "web", url: "https://hmi.local:8443/a?b=1" }, { node: "hmi.local", port: 8443 }],
    [{ kind: "web", url: "https://hmi.local/overview" }, null],
    [{ kind: "web", url: "not a url" }, null],
    [{ kind: "vnc", url: "pc-2" }, null],
  ] as const)("%j -> %j", (view, expected) => {
    expect(nodePortOf(view)).toEqual(expected);
  });
});
