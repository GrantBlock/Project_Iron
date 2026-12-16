// T8b: Shatter's renderer-side Host API (packages/frag HostApi 1.0), the Shatter half of products/frag/tickets/T8-host-adapters.md.
// One viewing area: the open view of the session in front (its web view's box or its VNC canvas). Capture goes through
// window.fragHost (electron/frag-preload.cjs) to the main process, which captures only that rect of Shatter's own window
// (webContents.capturePage) and saves the PNG in Frag/Local/captures. No capture while the view is stale (D32) or while
// Pause capture is on: then the question goes without a picture (noPictureReason, FragPanel's noPicture).
import { HOST_API_VERSION, type HostApi, type HostCapture, type HostContext, type HotkeyDef, type PanelParts, type Rect, type ToolbarButtonDef } from "../../../../../packages/frag";

export const SHATTER_AREA_ID = "shatter";
export const SHATTER_APP = "Shatter";
/** S2: the tab type's name (the context's detail for a Collide tab). */
const COLLIDE_TAB = "Collide";

export interface ShatterView {
  /** S2: "collide" is a Collide tab (its editor area, [data-testid="collide-area"]); its label is `Shatter · <file name>` (app). */
  kind: "web" | "vnc" | "collide";
  /** Rect of the view's pixels in CSS px (web: [data-testid="web-frame"], the framed page (S14), VNC: [data-testid="vnc-view"]), or null when not shown. A zero side counts as not shown. */
  rect: Rect | null;
  /** node:port of the source (nodePortOf); both set or both left out. */
  node?: string;
  port?: number;
  /** The session's name: the label when there is no node:port (A). */
  session: string;
  /** No live picture: the stale banner is up (web view stalled / VPN dropped) or the VNC view is not connected. */
  stale: boolean;
  /** Optional title of what is shown (a shortcut's label). */
  title?: string;
  /** S16: the demo app's name (its Builds row, demoAppName) when the web view is one; the label is then `Shatter · <app>`. */
  app?: string;
}

export interface ShatterHostDeps {
  /** window.fragHost: pixels already saved in Frag/Local/captures. */
  bridge: { capture(rect: Rect): Promise<{ path: string; dataUrl: string; width: number; height: number }> };
  /** The session in front's open view, or null when it has none (or Settings is in front). */
  view: () => ShatterView | null;
  /** The Pause capture toggle. */
  paused: () => boolean;
  /** webContents id of the main window; default 0 (A: the page does not know it; main captures its own window). */
  webContentsId?: number;
  mountPanelParts?: (parts: PanelParts) => void;
  mountPanel?: (el: HTMLElement) => void;
  unmountPanel?: () => void;
}

export type ShatterHost = HostApi & { noPictureReason(): string | null };

const unknownArea = (id: string) => new Error(`Shatter has one viewing area ("${SHATTER_AREA_ID}"), not "${id}".`);
const NOT_SHOWING = "Shatter's viewing area is not showing a view. Open a web page or a VNC desktop, then ask again.";
const STALE = "The view is stale (its picture is not live: stopped, disconnected or still connecting), so Frag does not capture it. Ask again once it is live.";
const PAUSED = "Capture is paused. Turn Pause capture off to send a picture.";
const OUTSIDE = "That part is outside Shatter's viewing area. Pick a part inside it.";

/** What FragPanel shows under an answer that went without a picture (one plain sentence each). */
export const NO_PICTURE = {
  paused: "Capture is paused, so Frag answered without a picture.",
  stale: "The view is stale (its picture is not live: stopped, disconnected or still connecting), so Frag answered without a picture.",
  none: "There is no open view to look at (no web page or VNC desktop in front), so Frag answered without a picture.",
} as const;

const shown = (r: Rect | null | undefined): r is Rect => !!r && r.width > 0 && r.height > 0;

/** Integers, rounded outward: x and y down, width and height up. */
const outward = (r: Rect): Rect => ({ x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) });

/** `sub` (relative to the area) moved into page coordinates and clamped inside the area; null when no part is inside. */
function inside(area: Rect, sub: Rect): Rect | null {
  const x0 = Math.max(area.x, area.x + sub.x);
  const y0 = Math.max(area.y, area.y + sub.y);
  const x1 = Math.min(area.x + area.width, area.x + sub.x + sub.width);
  const y1 = Math.min(area.y + area.height, area.y + sub.y + sub.height);
  if (![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Removable entries (addToolbarButton, registerHotkey): Shatter draws Frag in its own sidebar, so they are kept, not drawn (A). */
function registry<T>() {
  const items = new Set<T>();
  return (def: T) => {
    items.add(def);
    return () => void items.delete(def);
  };
}

/** "Shatter · <app>" for a demo app (S16), else "Shatter · node:port", or "Shatter · <session>" when the view has no node:port (A). */
export function viewLabel(view: ShatterView): string {
  if (view.app) return `${SHATTER_APP} · ${view.app}`;
  const where = view.node && view.port !== undefined ? `${view.node}:${view.port}` : view.session;
  return where ? `${SHATTER_APP} · ${where}` : SHATTER_APP;
}

const PORT = /^\d{1,5}$/;

/** node:port of a view: a VNC url is "node:port"; a web url counts only with an explicit port. null otherwise. */
export function nodePortOf(view: { kind: "web" | "vnc" | "collide"; url: string }): { node: string; port: number } | null {
  if (view.kind === "collide") return null;
  if (view.kind === "vnc") {
    const i = view.url.lastIndexOf(":");
    if (i <= 0) return null;
    const node = view.url.slice(0, i).replace(/^\[(.*)\]$/, "$1");
    const port = view.url.slice(i + 1);
    if (!PORT.test(port) || Number(port) < 1 || Number(port) > 65535 || !node) return null;
    return { node, port: Number(port) };
  }
  let u: URL;
  try {
    u = new URL(view.url);
  } catch {
    return null;
  }
  if (!u.port || !u.hostname) return null;
  return { node: u.hostname.replace(/^\[(.*)\]$/, "$1"), port: Number(u.port) };
}

export function createShatterHost(deps: ShatterHostDeps): ShatterHost {
  const webContentsId = deps.webContentsId ?? 0;
  const check = (id: string) => {
    if (id !== SHATTER_AREA_ID) throw unknownArea(id);
  };
  return {
    apiVersion: HOST_API_VERSION,
    listViewingAreas: () => {
      const view = deps.view();
      return view && shown(view.rect) ? [{ id: SHATTER_AREA_ID, label: viewLabel(view), webContentsId, rect: view.rect }] : [];
    },
    activeViewingArea: () => SHATTER_AREA_ID,
    capture: async (id: string, sub?: Rect): Promise<HostCapture> => {
      check(id);
      if (deps.paused()) throw new Error(PAUSED);
      const view = deps.view();
      if (!view || !shown(view.rect)) throw new Error(NOT_SHOWING);
      if (view.stale) throw new Error(STALE);
      const target = sub ? inside(view.rect, sub) : view.rect;
      if (!target) throw new Error(OUTSIDE);
      const shot = await deps.bridge.capture(outward(target));
      return { path: shot.path, dataUrl: shot.dataUrl, width: shot.width, height: shot.height, label: viewLabel(view) };
    },
    getContext: (id: string): HostContext => {
      check(id);
      const view = deps.view();
      if (!view) return { app: SHATTER_APP, area: SHATTER_APP };
      return { app: SHATTER_APP, area: viewLabel(view), ...(view.title ? { title: view.title } : {}), detail: view.kind === "vnc" ? "VNC desktop" : view.kind === "collide" ? COLLIDE_TAB : "Web page" };
    },
    noPictureReason: () => {
      if (deps.paused()) return NO_PICTURE.paused;
      const view = deps.view();
      if (!view || !shown(view.rect)) return NO_PICTURE.none;
      if (view.stale) return NO_PICTURE.stale;
      return null;
    },
    mountPanel: (el) => deps.mountPanel?.(el),
    unmountPanel: () => deps.unmountPanel?.(),
    mountPanelParts: (parts) => deps.mountPanelParts?.(parts),
    addToolbarButton: registry<ToolbarButtonDef>(),
    registerHotkey: registry<HotkeyDef>(),
    scope: () => null,
  };
}
