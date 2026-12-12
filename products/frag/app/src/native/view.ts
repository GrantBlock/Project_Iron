// T7: the viewing area's capture (window.frag.view.capture). Frag sees what its own viewing area shows: an opened image
// file is written as it is (as PNG), a PDF or a Markdown file is captured with webContents.capturePage of the stage's rect
// in Frag's own window, and a web page is loaded in a hidden page of the stage's size and captured there (A). Never
// desktopCapturer, never another app's window. Everything Electron is passed in; the file goes to <user data>/Local/captures.

export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewCaptureRequest {
  kind: "file" | "page";
  /** The file's name, or the page's host name. */
  name: string;
  /** An image file's bytes as a data: URL. */
  dataUrl?: string;
  /** A page's http(s) address. */
  url?: string;
  /** The stage's rect in CSS px. */
  rect?: ViewRect;
}

export interface ViewCapture {
  /** The PNG inside <user data>/Local/captures. */
  path: string;
  /** The PNG as a data: URL, for the strip. */
  dataUrl: string;
}

export interface ViewDeps {
  /** nativeImage.createFromDataURL(dataUrl).toPNG(), or null when it is not an image Electron can read. */
  imageToPng: (dataUrl: string) => Uint8Array | null;
  /** Frag's own window: webContents.capturePage(rect).toPNG(). */
  captureWindow: (rect: ViewRect) => Promise<Uint8Array | null>;
  /** A hidden page of that size loads the address; its capturePage().toPNG(). */
  capturePage: (url: string, size: { width: number; height: number }) => Promise<Uint8Array | null>;
  fs: { mkdirSync(p: string, o: { recursive: true }): unknown; writeFileSync(p: string, data: Uint8Array): void };
  path: { join(...parts: string[]): string };
  userData: () => string;
  now: () => Date;
}

export const BAD_CAPTURE = "Frag could not capture the viewing area: the request was not readable. Open the file or page again.";
export const NO_CAPTURE = "Could not capture the viewing area. Try again.";
const KEYS = ["kind", "name", "dataUrl", "url", "rect"];
/** An image file's data: URL may be at most this long (about 20 MB of picture, as a restored shot) (A). */
export const MAX_DATA_URL = 28 * 1024 * 1024;
const MAX_SIDE = 8192;
/** A web page's capture when the stage's size is not known (A). */
export const DEFAULT_PAGE_SIZE = { width: 1280, height: 800 };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The request from the page, checked: only the known keys, an image data: URL, an http(s) address, a rect of numbers. */
export function readCaptureRequest(v: unknown): ViewCaptureRequest {
  if (!isObj(v) || Object.keys(v).some((k) => !KEYS.includes(k))) throw new Error(BAD_CAPTURE);
  if ((v.kind !== "file" && v.kind !== "page") || typeof v.name !== "string" || v.name.length > 255) throw new Error(BAD_CAPTURE);
  const req: ViewCaptureRequest = { kind: v.kind, name: v.name };
  if (v.dataUrl !== undefined) {
    if (typeof v.dataUrl !== "string" || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(v.dataUrl) || v.dataUrl.length > MAX_DATA_URL) throw new Error(BAD_CAPTURE);
    req.dataUrl = v.dataUrl;
  }
  if (v.url !== undefined) {
    let u: URL;
    try {
      u = new URL(String(v.url));
    } catch {
      throw new Error(BAD_CAPTURE);
    }
    if (typeof v.url !== "string" || (u.protocol !== "http:" && u.protocol !== "https:")) throw new Error("Frag opens web pages with http:// or https:// addresses only.");
    req.url = u.href;
  }
  if (v.rect !== undefined) {
    const r = v.rect;
    if (!isObj(r) || !num(r.x) || !num(r.y) || !num(r.width) || !num(r.height)) throw new Error(BAD_CAPTURE);
    req.rect = { x: Math.max(0, Math.round(r.x)), y: Math.max(0, Math.round(r.y)), width: Math.min(MAX_SIDE, Math.round(r.width)), height: Math.min(MAX_SIDE, Math.round(r.height)) };
  }
  if (req.kind === "page" && !req.url) throw new Error(BAD_CAPTURE);
  if (req.kind === "file" && !req.dataUrl && !req.rect) throw new Error(BAD_CAPTURE);
  return req;
}

const pad = (n: number) => String(n).padStart(2, "0");
let seq = 0;
/** view-YYYYMMDD-HHMMSS-<n>.png in local time. */
export function viewFileName(d: Date): string {
  seq = (seq + 1) % 1000;
  return `view-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${seq}.png`;
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

export function createViewCapture(deps: ViewDeps): { capture(req: unknown): Promise<ViewCapture> } {
  return {
    async capture(value) {
      const req = readCaptureRequest(value);
      let png: Uint8Array | null;
      if (req.kind === "file" && req.dataUrl) {
        png = deps.imageToPng(req.dataUrl);
        if (!png || !png.length) throw new Error(`Frag could not read ${req.name} as a picture. Open another image.`);
      } else if (req.kind === "page") {
        const size = req.rect && req.rect.width >= 200 && req.rect.height >= 150 ? { width: req.rect.width, height: req.rect.height } : DEFAULT_PAGE_SIZE;
        let why = "the page did not load. Check the address and try again.";
        png = await deps.capturePage(req.url!, size).catch((e: unknown) => {
          if (e instanceof Error && e.message.startsWith("Frag ")) why = e.message;
          return null;
        });
        if (!png || !png.length) throw new Error(`Could not capture ${req.name}: ${why}`);
      } else {
        const r = req.rect!;
        if (r.width < 1 || r.height < 1) throw new Error(NO_CAPTURE);
        png = await deps.captureWindow(r).catch(() => null);
        if (!png || !png.length) throw new Error(NO_CAPTURE);
      }
      const dir = deps.path.join(deps.userData(), "Local", "captures");
      deps.fs.mkdirSync(dir, { recursive: true });
      const file = deps.path.join(dir, viewFileName(deps.now()));
      deps.fs.writeFileSync(file, png);
      return { path: file, dataUrl: `data:image/png;base64,${base64(png)}` };
    },
  };
}
