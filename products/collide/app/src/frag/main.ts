// T8a: the main-process side of Collide's Frag adapter, bundled into dist-electron/native.cjs (src/native/index.ts). Every
// Electron and Node module is passed in by electron/main.cjs, so the tests use fakes only. The engine is packages/frag's
// (the Frag app's T4 engine); the capture is only a rect of Collide's own editor window (webContents.capturePage), never
// desktopCapturer and never another window.
import { createEngine, type Answer, type Engine, type EngineDeps, type EngineStatus } from "../../../../../packages/frag/engine";
import type { Rect } from "../../../../../packages/frag/hostApi";

export { windowsSpawnPlan } from "../../../../../packages/frag/engine";

export const FRAG_CHANNELS = { capture: "frag:capture", ask: "frag:ask", status: "frag:status" } as const;

/** The largest side a capture may have (CSS px). */
export const MAX_CAPTURE_SIDE = 8192;

export interface FragEngineDeps {
  env: Record<string, string | undefined>;
  isPackaged: boolean;
  userData: () => string;
  spawn: EngineDeps["spawn"];
  fetch: EngineDeps["fetch"];
  timers: EngineDeps["timers"];
  path: EngineDeps["path"] & { join(...p: string[]): string };
  /** Default: no Netting host, no Claude Code path (A: Collide has no Frag settings in Run 1). */
  settings?: EngineDeps["settings"];
  realpath?: EngineDeps["realpath"];
  stat?: EngineDeps["stat"];
  platform?: EngineDeps["platform"];
  killTree?: EngineDeps["killTree"];
  now?: EngineDeps["now"];
}

/** <user data>/Frag/Local/captures: Frag's captures in Collide's user-data folder (A). */
export const capturesDir = (path: { join(...p: string[]): string }, userData: string) => path.join(userData, "Frag", "Local", "captures");

/** The shared engine with Collide's captures folder; FRAG_CLAUDE_BIN is honoured only when Collide is not packaged. */
export function createFragEngine(deps: FragEngineDeps): Engine {
  return createEngine({
    settings: deps.settings ?? (() => ({ nettingHost: "", claudePath: "" })),
    fetch: deps.fetch,
    spawn: deps.spawn,
    env: deps.env,
    isPackaged: deps.isPackaged,
    capturesDir: capturesDir(deps.path, deps.userData()),
    path: deps.path,
    timers: deps.timers,
    realpath: deps.realpath,
    stat: deps.stat,
    platform: deps.platform,
    killTree: deps.killTree,
    now: deps.now,
  });
}

export interface FragMainDeps {
  engine: Engine;
  /** Collide's editor window: webContents.capturePage(rect) as PNG bytes and their pixel size; null when the window is gone or hidden. */
  capturePage: (rect: Rect) => Promise<{ png: Uint8Array; width: number; height: number } | null>;
  /** The editor window's content size in CSS px, or null when there is no window. */
  contentSize: () => { width: number; height: number } | null;
  fs: { mkdirSync(p: string, o: { recursive: true }): unknown; writeFileSync(p: string, data: Uint8Array): void };
  path: { join(...p: string[]): string };
  userData: () => string;
  now: () => Date;
}

export interface FragShot {
  path: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface FragMain {
  capture(rect: unknown): Promise<FragShot>;
  ask(req: unknown): Promise<Answer>;
  status(): Promise<EngineStatus>;
}

const OUTSIDE = "Frag can only capture Collide's viewing area.";
const NO_WINDOW = "Collide's viewing area is not showing, so Frag could not capture it. Open Collide's window, then ask again.";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The page's rect, checked: finite numbers, x and y >= 0, sides > 0 and at most MAX_CAPTURE_SIDE, inside the window (+1 px). */
function checkRect(rect: unknown, size: { width: number; height: number }): Rect {
  if (typeof rect !== "object" || rect === null) throw new Error(OUTSIDE);
  const { x, y, width, height } = rect as Record<string, unknown>;
  if (!isNum(x) || !isNum(y) || !isNum(width) || !isNum(height)) throw new Error(OUTSIDE);
  if (x < 0 || y < 0 || width <= 0 || height <= 0 || width > MAX_CAPTURE_SIDE || height > MAX_CAPTURE_SIDE) throw new Error(OUTSIDE);
  if (x + width > size.width + 1 || y + height > size.height + 1) throw new Error(OUTSIDE);
  return { x, y, width, height };
}

const two = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function createFragMain(deps: FragMainDeps): FragMain {
  let last = "";
  let seq = 0;
  /** collide-YYYYMMDD-HHMMSS.png, then -2, -3, ... within the same second. */
  const fileName = () => {
    const s = stamp(deps.now());
    seq = s === last ? seq + 1 : 1;
    last = s;
    return `collide-${s}${seq > 1 ? `-${seq}` : ""}.png`;
  };
  return {
    capture: async (rect) => {
      const size = deps.contentSize();
      if (!size) throw new Error(NO_WINDOW);
      const r = checkRect(rect, size);
      const image = await deps.capturePage(r);
      if (!image) throw new Error(NO_WINDOW);
      const dir = capturesDir(deps.path, deps.userData());
      deps.fs.mkdirSync(dir, { recursive: true });
      const file = deps.path.join(dir, fileName());
      deps.fs.writeFileSync(file, image.png);
      return { path: file, dataUrl: `data:image/png;base64,${toBase64(image.png)}`, width: image.width, height: image.height };
    },
    // The engine checks the prompt, and that imagePath is a file inside the captures folder.
    ask: (req) => deps.engine.ask(req as Parameters<Engine["ask"]>[0]),
    status: () => deps.engine.status(),
  };
}

type Handler = (event: { senderFrame?: { url: string } | null }, ...args: unknown[]) => unknown;

export interface FragIpcDeps {
  ipcMain: { handle(channel: string, fn: Handler): void };
  isTrusted: (url: string) => boolean;
  main: Pick<FragMain, "capture" | "ask" | "status">;
}

const UNTRUSTED = "Frag answers only Collide's own pages.";

/** The three Frag channels; each answers { ok: true, value } or { ok: false, error }, and nothing to a page that is not Collide's. */
export function registerFragIpc(deps: FragIpcDeps): string[] {
  const calls: Record<string, (args: unknown[]) => Promise<unknown>> = {
    [FRAG_CHANNELS.capture]: (a) => deps.main.capture(a[0]),
    [FRAG_CHANNELS.ask]: (a) => deps.main.ask(a[0]),
    [FRAG_CHANNELS.status]: () => deps.main.status(),
  };
  for (const [channel, call] of Object.entries(calls)) {
    deps.ipcMain.handle(channel, async (event, ...args) => {
      const url = event?.senderFrame?.url;
      if (typeof url !== "string" || !deps.isTrusted(url)) return { ok: false, error: UNTRUSTED };
      try {
        return { ok: true, value: await call(args) };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    });
  }
  return Object.keys(calls);
}
