// The Frag circle's snapshot (Grant 2026-12-11), with fake windows, capturer and file system.
import { describe, expect, it, vi } from "vitest";
import { MINIMIZE_WAIT_MS, NO_SCREEN, OVERLAY_MARGIN, OVERLAY_SIZE, overlayOptions, snapFileName, takeSnapshot, type SnapDeps, type WindowLike } from "./snap";

const win = (visible = true, minimized = false) => {
  const log: string[] = [];
  const w: WindowLike & { log: string[] } = {
    log,
    isDestroyed: () => false,
    isVisible: () => visible,
    isMinimized: () => minimized,
    minimize: () => void log.push("minimize"),
    hide: () => void log.push("hide"),
    showInactive: () => void log.push("show"),
  };
  return w;
};

function deps(over: Partial<SnapDeps> = {}) {
  const order: string[] = [];
  const main = win();
  const overlay = win();
  const written: [string, Uint8Array][] = [];
  const d: SnapDeps = {
    main: () => main,
    overlay: () => overlay,
    display: () => ({ id: 7, size: { width: 1920, height: 1080 }, scaleFactor: 1.5 }),
    getSources: vi.fn(async () => {
      order.push(`capture after ${[...main.log, ...overlay.log].join(",")}`);
      return [
        { display_id: "3", thumbnail: { isEmpty: () => false, toPNG: () => new Uint8Array([9]) } },
        { display_id: "7", thumbnail: { isEmpty: () => false, toPNG: () => new Uint8Array([1, 2, 3]) } },
      ];
    }),
    fs: { mkdirSync: vi.fn(), writeFileSync: (p, data) => void written.push([p, data]) },
    path: { join: (...p: string[]) => p.join("/") },
    userData: () => "/ud/Frag",
    wait: vi.fn(async () => {}),
    now: () => new Date(2026, 11, 11, 10, 9, 5),
    ...over,
  };
  return { d, main, overlay, written, order };
}

describe("overlayOptions", () => {
  it("a small frameless, transparent, always-on-top window at the bottom right of the work area, not in the taskbar", () => {
    const o = overlayOptions({ x: 0, y: 0, width: 1920, height: 1040 });
    expect(o).toMatchObject({ width: OVERLAY_SIZE, height: OVERLAY_SIZE, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false });
    expect([o.x, o.y]).toEqual([1920 - OVERLAY_SIZE - OVERLAY_MARGIN, 1040 - OVERLAY_SIZE - OVERLAY_MARGIN]);
  });
});

describe("takeSnapshot", () => {
  it("open Frag: minimizes it and hides the circle before the shot, then shows the circle again", async () => {
    const { d, main, overlay, order } = deps();
    const s = await takeSnapshot(d);
    expect(order).toEqual(["capture after minimize,hide"]);
    expect(main.log).toEqual(["minimize"]);
    expect(overlay.log).toEqual(["hide", "show"]);
    expect(d.wait).toHaveBeenCalledWith(MINIMIZE_WAIT_MS);
    expect(s.minimized).toBe(true);
  });

  it("captures the circle's screen at full pixel size and saves it in Local/captures", async () => {
    const { d, written } = deps();
    const s = await takeSnapshot(d);
    expect(d.getSources).toHaveBeenCalledWith({ types: ["screen"], thumbnailSize: { width: 2880, height: 1620 } });
    expect(written).toEqual([["/ud/Frag/Local/captures/snap-20261211-100905.png", new Uint8Array([1, 2, 3])]]);
    expect(s).toMatchObject({ path: "/ud/Frag/Local/captures/snap-20261211-100905.png", dataUrl: "data:image/png;base64,AQID", width: 2880, height: 1620 });
  });

  it("Take shot from Frag's window: the circle was hidden and stays hidden", async () => {
    const { d, main } = deps();
    const hidden = win(false);
    const s = await takeSnapshot({ ...d, overlay: () => hidden });
    expect(s.minimized).toBe(true);
    expect(main.log).toEqual(["minimize"]);
    expect(hidden.log).toEqual([]);
  });

  it("Frag already minimized or closed: nothing to minimize", async () => {
    const a = deps({ main: () => win(true, true) });
    expect((await takeSnapshot(a.d)).minimized).toBe(false);
    const b = deps({ main: () => null });
    expect((await takeSnapshot(b.d)).minimized).toBe(false);
  });

  it("no screen captured: a plain error, and the circle comes back", async () => {
    const { d, overlay } = deps({ getSources: async () => [] });
    await expect(takeSnapshot(d)).rejects.toThrow(NO_SCREEN);
    expect(overlay.log).toEqual(["hide", "show"]);
  });

  it("file names use local time", () => {
    expect(snapFileName(new Date(2026, 0, 2, 3, 4, 5))).toBe("snap-20260102-030405.png");
  });
});
