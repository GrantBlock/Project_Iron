// SPDX-License-Identifier: AGPL-3.0-only
// T6: the main-process side of window.jolt.clipboard (test/T6-CONTRACT.md section 4). The page never sees the Agent's
// address: the main process lists the clips, reads a clean clip's content, hands Copy to Electron's clipboard and sends
// Delete and Clear to the Agent. Every clip is stripped to its stub here when it is not clean (src/clipboard/strip.ts), so
// nothing of a masked or blocked clip but its stub crosses to the page; content() refuses a stub (and an id it does not
// know) without asking the Agent. Every argument from the page is checked. Electron's clipboard is passed in.
import { fromBase64, toBase64, type ClipContent, type ClipWrite } from "../clipboard/source";
import { stripClip, stripClipList, type ClipChange } from "../clipboard/strip";
import { isStub } from "../clipboard/stub";
import type { Clip } from "../contract";

export type ClipFetch = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface ClipboardMainDeps {
  fetch: ClipFetch;
  agentUrl: string;
  /** Electron's clipboard.writeText. */
  writeText(text: string): void;
  /** Electron's clipboard.writeImage of this PNG (main.cjs makes the nativeImage). */
  writeImage(png: Uint8Array): void;
}

/** Most text one Copy hands to the clipboard, and most bytes of one image (A: 64 MiB; the Agent's own limits are lower). */
export const MAX_WRITE_TEXT = 64 * 1024 * 1024;
export const MAX_WRITE_IMAGE = 64 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface ClipboardMain {
  list(): Promise<Clip[]>;
  content(id: unknown): Promise<ClipContent>;
  write(p: unknown): Promise<void>;
  delete(id: unknown): Promise<void>;
  clear(): Promise<void>;
  /** What the Agent's event stream said (keeps the main process's view of each clip's status current). */
  noteChange(change: ClipChange): ClipChange | null;
  /** JOLT_E2E: a copy of what was last handed to Electron's clipboard. */
  lastWrite(): ClipWrite | null;
  /** T7: this PC's clip `id` as the main process last listed or heard of it (stripped), or undefined. */
  get(id: string): Clip | undefined;
}

const fail = (msg: string): never => {
  throw new Error(msg);
};
const checkId = (id: unknown): string => (typeof id === "string" && id.length > 0 && id.length <= 200 ? id : fail("A clip id is a short text."));

/** The write of window.jolt.clipboard.write, checked: exactly one of the two shapes, nothing more. */
export function checkWrite(p: unknown): ClipWrite {
  if (!p || typeof p !== "object" || Array.isArray(p)) fail("Copy needs { kind, … }.");
  const o = p as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(",");
  if (o.kind === "text") {
    if (keys !== "kind,text" || typeof o.text !== "string") fail("A text copy is { kind: \"text\", text }.");
    if ((o.text as string).length > MAX_WRITE_TEXT) fail("The text is too large to copy.");
    return { kind: "text", text: o.text as string };
  }
  if (o.kind === "image") {
    if (keys !== "base64,kind,mime" || o.mime !== "image/png" || typeof o.base64 !== "string") fail("An image copy is { kind: \"image\", mime: \"image/png\", base64 }.");
    const b64 = o.base64 as string;
    if (b64.length === 0 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || (b64.length / 4) * 3 > MAX_WRITE_IMAGE + 3) fail("The image is not a base64 PNG.");
    return { kind: "image", mime: "image/png", base64: b64 };
  }
  return fail("Copy takes text or a PNG image.");
}

export function createClipboardMain(d: ClipboardMainDeps): ClipboardMain {
  const base = `${d.agentUrl.replace(/\/+$/, "")}/v1/clips`;
  const known = new Map<string, Clip>();
  let last: ClipWrite | null = null;

  const send = async (method: string, url: string) => {
    let res: Awaited<ReturnType<ClipFetch>>;
    try {
      res = await d.fetch(url, { method, headers: { accept: "application/json" } });
    } catch {
      throw new Error("The Netting Agent on this PC did not answer.");
    }
    if (!res.ok) throw new Error(`The Agent answered ${res.status}.`);
    return res;
  };

  return {
    async list() {
      const clips = stripClipList(await (await send("GET", base)).json());
      known.clear();
      for (const c of clips) known.set(c.id, c);
      return clips;
    },
    async content(rawId) {
      const id = checkId(rawId);
      const c = known.get(id);
      // Refused before any request: a stub's content is never asked for, and an id the list never gave is not read.
      if (!c || isStub(c)) throw new Error("This clip has no content Jolt may read.");
      if (c.type === "text" || c.type === "markdown") {
        if (typeof c.content !== "string") throw new Error("This clip has no text.");
        return { text: c.content };
      }
      if (c.type === "image" || c.type === "snip") {
        const bytes = new Uint8Array(await (await send("GET", `${base}/${encodeURIComponent(id)}/blob`)).arrayBuffer());
        return { mime: "image/png", base64: toBase64(bytes) };
      }
      throw new Error("This clip has no content Jolt can copy.");
    },
    async write(p) {
      const w = checkWrite(p);
      if (w.kind === "text") {
        d.writeText(w.text);
        last = { kind: "text", text: w.text };
        return;
      }
      const png = fromBase64(w.base64);
      if (png.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((b, i) => png[i] !== b)) throw new Error("The image is not a PNG.");
      d.writeImage(png);
      last = { kind: "image", mime: "image/png", base64: toBase64(png) };
    },
    async delete(rawId) {
      const id = checkId(rawId);
      await send("DELETE", `${base}/${encodeURIComponent(id)}`);
      known.delete(id);
    },
    async clear() {
      await send("DELETE", base);
      known.clear();
    },
    noteChange(change) {
      if (change.type === "deleted") {
        known.delete(change.id);
        return { type: "deleted", id: change.id };
      }
      const clip = stripClip(change.clip);
      if (!clip) return null;
      known.set(clip.id, clip);
      return { type: "captured", clip };
    },
    lastWrite: () => (last ? { ...last } : null),
    get: (id) => known.get(id),
  };
}
