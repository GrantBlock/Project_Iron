// T8b: the main-process side of Shatter's Frag adapter, bundled into dist-electron/native.cjs (src/native/index.ts). Every
// Electron and Node module is passed in by electron/frag-main.cjs, so the tests use fakes only. The engine is packages/frag's;
// the capture is only a rect of Shatter's own main window (webContents.capturePage), never a web view's guest, never
// desktopCapturer. Pin to Clipboard stores the answer as a text clip through Shatter's existing clip API (runtime.clips.add).
// The pattern is Collide's src/frag/main.ts (T8a).
import { createEngine, type Answer, type Engine, type EngineDeps, type EngineStatus } from "../../../../../packages/frag/engine";
import type { Rect } from "../../../../../packages/frag/hostApi";
import type { NewClip } from "../native/clip";

export { windowsSpawnPlan } from "../../../../../packages/frag/engine";

export const FRAG_CHANNELS = { capture: "frag:capture", ask: "frag:ask", status: "frag:status", pin: "frag:pin" } as const;

/** The largest side a capture may have (CSS px). */
export const MAX_CAPTURE_SIDE = 8192;
/** A pinned answer's clip name: "Frag answer: " and the answer's first line, cut at this many characters. */
export const PIN_NAME_CHARS = 60;
export const PIN_FILE = "frag-answer.txt";
/** The longest answer Pin stores (characters); a longer one is refused with a plain message. */
export const PIN_MAX_CHARS = 20_000;

export interface FragEngineDeps {
  env: Record<string, string | undefined>;
  isPackaged: boolean;
  userData: () => string;
  spawn: EngineDeps["spawn"];
  fetch: EngineDeps["fetch"];
  timers: EngineDeps["timers"];
  path: EngineDeps["path"] & { join(...p: string[]): string };
  /** Default: no Netting host, no Claude Code path (A: Shatter has no Frag settings in Run 1). */
  settings?: EngineDeps["settings"];
  realpath?: EngineDeps["realpath"];
  stat?: EngineDeps["stat"];
  platform?: EngineDeps["platform"];
  killTree?: EngineDeps["killTree"];
  now?: EngineDeps["now"];
}

/** <user data>/Frag/Local/captures: Frag's captures in Shatter's user-data folder (A, as Collide). */
export const capturesDir = (path: { join(...p: string[]): string }, userData: string) => path.join(userData, "Frag", "Local", "captures");

/** The shared engine with Shatter's captures folder; FRAG_CLAUDE_BIN is honoured only when Shatter is not packaged. */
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
  /** Shatter's main window: webContents.capturePage(rect) as PNG bytes and their pixel size; null when the window is gone or hidden. */
  capturePage: (rect: Rect) => Promise<{ png: Uint8Array; width: number; height: number } | null>;
  /** The main window's content size in CSS px, or null when there is no window. */
  contentSize: () => { width: number; height: number } | null;
  /** existsSync (optional): a name already in the folder (an earlier run's) is skipped, so a capture never overwrites one. */
  fs: { mkdirSync(p: string, o: { recursive: true }): unknown; writeFileSync(p: string, data: Uint8Array): void; existsSync?(p: string): boolean };
  path: { join(...p: string[]): string };
  userData: () => string;
  now: () => Date;
  /** runtime.clips.add: Shatter's existing clip API (the host stores the clip and sends clip-added). */
  addClip: (sessionId: string, clip: NewClip) => Promise<{ id: string; name: string }>;
  /** This PC's name, as main.cjs has it. */
  sourcePC: () => string;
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
  /** Pin to Clipboard: the answer as one text clip of the session. */
  pin(req: unknown): Promise<{ id: string; name: string }>;
}

const OUTSIDE = "Frag can only capture Shatter's viewing area.";
const NO_WINDOW = "Shatter's viewing area is not showing, so Frag could not capture it. Open Shatter's window, then ask again.";
const BAD_PIN = "Frag could not pin that answer: it needs a session and some text.";
const LONG_PIN = `Frag could not pin that answer: it is longer than ${PIN_MAX_CHARS.toLocaleString("en")} characters. Copy the part you need instead.`;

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

/** "Frag answer: <the first line with text, control characters as spaces, cut at PIN_NAME_CHARS characters>". */
export function pinName(text: string): string {
  // eslint-disable-next-line no-control-regex
  const line = (text.split(/\r\n|\r|\n/).find((l) => l.trim()) ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").trim();
  const cut = Array.from(line).slice(0, PIN_NAME_CHARS).join("").trim();
  return `Frag answer: ${cut}`.trim();
}

/** The checked pin request; throws an Error that says Pin for anything else. */
function checkPin(req: unknown): { sessionId: string; text: string } {
  if (typeof req !== "object" || req === null) throw new Error(BAD_PIN);
  const { sessionId, text } = req as Record<string, unknown>;
  if (typeof sessionId !== "string" || !sessionId || typeof text !== "string" || !text.trim()) throw new Error(BAD_PIN);
  if (text.length > PIN_MAX_CHARS) throw new Error(LONG_PIN);
  return { sessionId, text };
}

export function createFragMain(deps: FragMainDeps): FragMain {
  let last = "";
  let seq = 0;
  /** shatter-YYYYMMDD-HHMMSS.png, then -2, -3, ... within the same second. */
  const fileName = () => {
    const s = stamp(deps.now());
    seq = s === last ? seq + 1 : 1;
    last = s;
    return `shatter-${s}${seq > 1 ? `-${seq}` : ""}.png`;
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
      // Unique across restarts too: a name an earlier run left in the folder takes the next "-n" (review round 1).
      let file = deps.path.join(dir, fileName());
      for (let i = 0; i < 1000 && deps.fs.existsSync?.(file); i++) file = deps.path.join(dir, fileName());
      deps.fs.writeFileSync(file, image.png);
      return { path: file, dataUrl: `data:image/png;base64,${toBase64(image.png)}`, width: image.width, height: image.height };
    },
    // The engine checks the prompt, and that imagePath is a file inside the captures folder.
    ask: (req) => deps.engine.ask(req as Parameters<Engine["ask"]>[0]),
    status: () => deps.engine.status(),
    pin: async (req) => {
      const { sessionId, text } = checkPin(req);
      // (A) The clip origins have no Frag: "Other app" is the nearest (ISSUES).
      const clip: NewClip = { type: "text", origin: "other-app", name: pinName(text), sourcePC: deps.sourcePC(), files: [{ name: PIN_FILE, data: toBase64(new TextEncoder().encode(text)) }] };
      const stored = await deps.addClip(sessionId, clip);
      return { id: stored.id, name: stored.name };
    },
  };
}

type Handler = (event: { senderFrame?: { url: string } | null }, ...args: unknown[]) => unknown;

export interface FragIpcDeps {
  ipcMain: { handle(channel: string, fn: Handler): void };
  /** Is it Shatter's own page (a web view's guest is another page). */
  isTrusted: (url: string) => boolean;
  main: Pick<FragMain, "capture" | "ask" | "status" | "pin">;
}

const UNTRUSTED = "Frag answers only Shatter's own page.";

/** The four Frag channels; each answers { ok: true, value } or { ok: false, error }, and nothing to a page that is not Shatter's. */
export function registerFragIpc(deps: FragIpcDeps): string[] {
  const calls: Record<string, (args: unknown[]) => Promise<unknown>> = {
    [FRAG_CHANNELS.capture]: (a) => deps.main.capture(a[0]),
    [FRAG_CHANNELS.ask]: (a) => deps.main.ask(a[0]),
    [FRAG_CHANNELS.status]: () => deps.main.status(),
    [FRAG_CHANNELS.pin]: (a) => deps.main.pin(a[0]),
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
