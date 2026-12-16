// S14: the device frame of a web view (Phone, Tablet, Fit), remembered per app in localStorage["shatter.frames"].
// An app is the web view's origin plus the first path segment of its URL (localhost:4318/hoard/ is Hoard).

export type DeviceFrame = "phone" | "tablet" | "fit";

export const FRAMES_KEY = "shatter.frames";

/** Device sizes in CSS px (Grant 2026-12-14): Phone = Pixel 9 Pro, Tablet = iPad Pro 11". */
export const FRAME_SIZES = { phone: { width: 412, height: 915 }, tablet: { width: 834, height: 1194 } } as const;

const FRAMES: readonly DeviceFrame[] = ["phone", "tablet", "fit"];
export const isFrame = (v: unknown): v is DeviceFrame => typeof v === "string" && (FRAMES as readonly string[]).includes(v);

/** Origin + first path segment, no trailing slash, no query or hash; null for anything not an http(s) URL. */
export function appKey(url: string): string | null {
  const first = (path: string) => path.split(/[?#]/)[0].split("/").find((p) => p !== "");
  const key = (origin: string, path: string) => {
    const seg = first(path);
    return seg ? `${origin}/${seg}` : origin;
  };
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return key(u.origin, u.pathname);
  } catch {
    // A bracketed host that is not an IPv6 address (a placeholder such as [host-1]) is still kept as written.
    const m = /^(https?):\/\/(\[[^\]\s/?#@]+\])(?::(\d+))?([/?#].*)?$/i.exec(url.trim());
    if (!m) return null;
    const scheme = m[1].toLowerCase();
    const port = m[3] && !((scheme === "http" && m[3] === "80") || (scheme === "https" && m[3] === "443")) ? `:${m[3]}` : "";
    return key(`${scheme}://${m[2].toLowerCase()}${port}`, m[4] ?? "");
  }
}

function defaultStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadFrames(storage: Pick<Storage, "getItem"> | undefined = defaultStorage()): Record<string, DeviceFrame> {
  try {
    const raw = storage?.getItem(FRAMES_KEY);
    if (!raw) return {};
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, DeviceFrame> = {};
    for (const [k, f] of Object.entries(v as Record<string, unknown>)) if (isFrame(f)) out[k] = f;
    return out;
  } catch {
    return {};
  }
}

export function saveFrames(frames: Record<string, DeviceFrame>, storage: Pick<Storage, "setItem"> | undefined = defaultStorage()): void {
  try {
    storage?.setItem(FRAMES_KEY, JSON.stringify(frames));
  } catch {
    /* storage full or blocked: the frame lasts until the window closes */
  }
}

export function frameFor(frames: Record<string, DeviceFrame>, key: string | null): DeviceFrame {
  if (key === null || !Object.prototype.hasOwnProperty.call(frames, key)) return "fit";
  const f = frames[key];
  return isFrame(f) ? f : "fit";
}

export function setFrame(frames: Record<string, DeviceFrame>, key: string, frame: DeviceFrame): Record<string, DeviceFrame> {
  return { ...frames, [key]: frame };
}

/**
 * The framed box in an area: the device size as layout size (what the page sees), scaled down as a whole to fit
 * (never up), centred. Null for Fit (the view fills the area). An empty area gives scale 0.
 */
export function frameLayout(area: { width: number; height: number }, frame: DeviceFrame): null | { width: number; height: number; scale: number; left: number; top: number } {
  if (frame === "fit") return null;
  const { width, height } = FRAME_SIZES[frame];
  const aw = Number.isFinite(area.width) ? area.width : 0;
  const ah = Number.isFinite(area.height) ? area.height : 0;
  const scale = aw <= 0 || ah <= 0 ? 0 : Math.min(1, aw / width, ah / height);
  return { width, height, scale, left: Math.max(0, (aw - width * scale) / 2), top: Math.max(0, (ah - height * scale) / 2) };
}
