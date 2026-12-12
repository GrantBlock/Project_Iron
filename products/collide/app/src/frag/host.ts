// T8a: Collide's renderer-side Host API (packages/frag HostApi 1.0). One viewing area, Collide's: the workspace section
// (data-testid="viewing-area"). Capture goes through window.fragHost (electron/frag-preload.cjs) to the main process, which
// captures only that rect of Collide's own window (webContents.capturePage) and saves the PNG in Frag/Local/captures.
import { HOST_API_VERSION, type HostApi, type HostCapture, type HostContext, type HotkeyDef, type Rect, type ToolbarButtonDef } from "../../../../../packages/frag";

export const COLLIDE_AREA_ID = "collide";
export const COLLIDE_LABEL = "Collide";

export interface CollideHostDeps {
  /** The page side of the main process: window.fragHost. Pixels already saved in Frag/Local/captures. */
  bridge: { capture(rect: Rect): Promise<{ path: string; dataUrl: string; width: number; height: number }> };
  /** Collide's viewing area as it is on screen now, in CSS px, or null when it is not shown. A zero side counts as not shown. */
  viewingRect: () => Rect | null;
  /** Optional extra context of the front tab. */
  tab?: () => { title?: string; detail?: string };
  /** webContents id of the editor window; default 0 (A: the page does not know it; the main process captures its own window). */
  webContentsId?: number;
  mountPanel?: (el: HTMLElement) => void;
  unmountPanel?: () => void;
}

const unknownArea = (id: string) => new Error(`Collide has one viewing area ("${COLLIDE_AREA_ID}"), not "${id}".`);
const NOT_SHOWING = "Collide's viewing area is not showing. Open the full view, then ask again.";
const OUTSIDE = "That part is outside Collide's viewing area. Pick a part inside it.";

const shown = (r: Rect | null): r is Rect => !!r && r.width > 0 && r.height > 0;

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

/** Removable entries (addToolbarButton, registerHotkey): Collide shows its own Frag button, so they are kept, not drawn (A). */
function registry<T>() {
  const items = new Set<T>();
  return (def: T) => {
    items.add(def);
    return () => void items.delete(def);
  };
}

export function createCollideHost(deps: CollideHostDeps): HostApi {
  const webContentsId = deps.webContentsId ?? 0;
  const check = (id: string) => {
    if (id !== COLLIDE_AREA_ID) throw unknownArea(id);
  };
  return {
    apiVersion: HOST_API_VERSION,
    listViewingAreas: () => {
      const rect = deps.viewingRect();
      return shown(rect) ? [{ id: COLLIDE_AREA_ID, label: COLLIDE_LABEL, webContentsId, rect }] : [];
    },
    activeViewingArea: () => COLLIDE_AREA_ID,
    capture: async (id: string, sub?: Rect): Promise<HostCapture> => {
      check(id);
      const area = deps.viewingRect();
      if (!shown(area)) throw new Error(NOT_SHOWING);
      const target = sub ? inside(area, sub) : area;
      if (!target) throw new Error(OUTSIDE);
      const shot = await deps.bridge.capture(outward(target));
      return { path: shot.path, dataUrl: shot.dataUrl, width: shot.width, height: shot.height, label: COLLIDE_LABEL };
    },
    getContext: (id: string): HostContext => {
      check(id);
      return { app: COLLIDE_LABEL, area: COLLIDE_LABEL, ...(deps.tab?.() ?? {}) };
    },
    mountPanel: (el) => deps.mountPanel?.(el),
    unmountPanel: () => deps.unmountPanel?.(),
    addToolbarButton: registry<ToolbarButtonDef>(),
    registerHotkey: registry<HotkeyDef>(),
    scope: () => null,
  };
}
