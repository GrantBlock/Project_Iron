// Take shot (Grant 2026-12-11): the Take shot button in Frag's viewing area, or the Frag circle, an always-on-top
// round window shown only while Frag is minimized. If Frag's window is open it is minimized first so the shot shows
// what is behind it; the circle hides itself for the shot. Afterwards Frag's window comes back and the shot is shown
// in its viewing area (the session keeps every shot until New session); nothing is sent to the engine until Grant asks. Electron's modules are passed in, so all of this is unit-tested.
// Grant's decision replaces START.md "Never in scope: capture of anything outside a viewing area" for this button.

/** The circle window's size in px (the circle is 56 px; the rest is room for its shadow). */
export const OVERLAY_SIZE = 72;
/** Gap between the circle and the edges of the screen's work area. */
export const OVERLAY_MARGIN = 16;
/** Time for Windows to finish the minimize animation before the shot. */
export const MINIMIZE_WAIT_MS = 350;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** BrowserWindow options for the circle: frameless, transparent, always on top, not in the taskbar. */
export function overlayOptions(workArea: Rect) {
  return {
    width: OVERLAY_SIZE,
    height: OVERLAY_SIZE,
    x: workArea.x + workArea.width - OVERLAY_SIZE - OVERLAY_MARGIN,
    y: workArea.y + workArea.height - OVERLAY_SIZE - OVERLAY_MARGIN,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
  };
}

export interface WindowLike {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  minimize(): void;
  hide(): void;
  showInactive(): void;
}

export interface ThumbnailLike {
  isEmpty(): boolean;
  toPNG(): Uint8Array;
}

export interface ScreenSource {
  display_id: string;
  thumbnail: ThumbnailLike;
}

export interface DisplayInfo {
  id: number;
  size: { width: number; height: number };
  scaleFactor: number;
}

export interface SnapDeps {
  /** Frag's main window, or null when it is closed. */
  main: () => WindowLike | null;
  /** The circle window. */
  overlay: () => WindowLike | null;
  /** The display the circle sits on. */
  display: () => DisplayInfo;
  /** desktopCapturer.getSources. */
  getSources: (opts: { types: ["screen"]; thumbnailSize: { width: number; height: number } }) => Promise<ScreenSource[]>;
  fs: { mkdirSync(p: string, o: { recursive: true }): unknown; writeFileSync(p: string, data: Uint8Array): void };
  path: { join(...parts: string[]): string };
  /** The user-data folder (%APPDATA%/Frag/). */
  userData: () => string;
  wait: (ms: number) => Promise<void>;
  now: () => Date;
}

export interface Snapshot {
  /** Where the PNG was saved (Local: <user data>/Local/captures/). */
  path: string;
  /** The PNG as a data: URL, for the chat. */
  dataUrl: string;
  width: number;
  height: number;
  takenAt: string;
  /** True when Frag's window was open and was minimized for the shot. */
  minimized: boolean;
}

export const NO_SCREEN = "Frag could not capture the screen. On Windows, check that screen capture is not blocked, then press the circle again.";

const pad = (n: number) => String(n).padStart(2, "0");
/** snap-YYYYMMDD-HHMMSS.png in local time. */
export function snapFileName(d: Date): string {
  return `snap-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
}

const live = (w: WindowLike | null): w is WindowLike => !!w && !w.isDestroyed();

/**
 * Take the snapshot. A circle that was shown is shown again, even when the shot fails. Bringing Frag's window back is the
 * caller's job (main.cjs: showMain, then send the snapshot to the page).
 */
export async function takeSnapshot(deps: SnapDeps): Promise<Snapshot> {
  const main = deps.main();
  const overlay = deps.overlay();
  const minimized = live(main) && main.isVisible() && !main.isMinimized();
  const circleShown = live(overlay) && overlay.isVisible();
  if (minimized) main.minimize();
  if (circleShown) overlay.hide();
  try {
    await deps.wait(MINIMIZE_WAIT_MS);
    const d = deps.display();
    const width = Math.round(d.size.width * d.scaleFactor);
    const height = Math.round(d.size.height * d.scaleFactor);
    const sources = await deps.getSources({ types: ["screen"], thumbnailSize: { width, height } });
    const source = sources.find((s) => s.display_id === String(d.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error(NO_SCREEN);
    const png = source.thumbnail.toPNG();
    const at = deps.now();
    const dir = deps.path.join(deps.userData(), "Local", "captures");
    deps.fs.mkdirSync(dir, { recursive: true });
    const file = deps.path.join(dir, snapFileName(at));
    deps.fs.writeFileSync(file, png);
    const dataUrl = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
    return { path: file, dataUrl, width, height, takenAt: at.toISOString(), minimized };
  } finally {
    if (circleShown && live(overlay)) overlay.showInactive();
  }
}
