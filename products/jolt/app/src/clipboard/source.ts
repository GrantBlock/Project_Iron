// SPDX-License-Identifier: AGPL-3.0-only
// T6: where the Clipboard panel gets its clips from and where Copy, Delete and Clear go (test/T6-CONTRACT.md sections 3, 4).
//   Electron: window.jolt.clipboard (the main process's Agent client; it strips every non-clean clip before it crosses).
//   Browser build: the page's own Agent client on ?agent= (GET /v1/clips, the event stream), navigator.clipboard for Copy.
// Both strip again what they receive (src/clipboard/strip.ts): the page never holds a stub's content, blob or preview, and
// neither source ever asks the Agent anything about a stub (imageBytes refuses one before any request).
import type { Clip } from "../contract";
import { stripChange, stripClipList, type ClipChange } from "./strip";
import { isStub } from "./stub";

export interface ClipSource {
  /** The Agent's history, every non-clean clip stripped to its stub. */
  list(): Promise<Clip[]>;
  /** clip.captured / clip.deleted. Returns the unsubscribe. */
  onChanged(cb: (change: ClipChange) => void): () => void;
  /** The event stream (re)opened: read the list again. */
  onReopen?(cb: () => void): () => void;
  /** The PNG of a clean image or snip (rejects for a stub without asking anyone). */
  imageBytes(clip: Clip): Promise<Uint8Array>;
  /** Copy to this PC's clipboard. */
  copyText(text: string): Promise<void>;
  copyImage(png: Uint8Array): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

const refuseStub = (clip: Clip): void => {
  if (isStub(clip) || (clip.type !== "image" && clip.type !== "snip")) throw new Error("Only a clean image or snip has a picture to read.");
};

// ---- browser build ----

type HttpFetch = (url: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface HttpClipDeps {
  fetch: HttpFetch;
  agentUrl: string;
  /** The page's Agent client (src/native/agentClient.ts): its event stream. */
  events: { onClipChanged(cb: (c: ClipChange) => void): () => void; onStreamOpen(cb: () => void): () => void };
  /** navigator.clipboard and ClipboardItem of the page (Copy calls exactly writeText and write). */
  clipboard: () => { writeText(t: string): Promise<void>; write(items: unknown[]): Promise<void> } | undefined;
  makeItem: (png: Uint8Array) => unknown;
}

export function httpClipSource(d: HttpClipDeps): ClipSource {
  const base = `${d.agentUrl.replace(/\/+$/, "")}/v1/clips`;
  const send = async (method: string, url: string) => {
    let res: Awaited<ReturnType<HttpFetch>>;
    try {
      res = await d.fetch(url, { method, headers: { accept: "application/json" } });
    } catch {
      throw new Error("The Netting Agent on this PC did not answer.");
    }
    if (!res.ok) throw new Error(`The Agent answered ${res.status}.`);
    return res;
  };
  const clip = () => {
    const c = d.clipboard();
    if (!c) throw new Error("This browser gives no clipboard to the page.");
    return c;
  };
  return {
    list: async () => stripClipList(await (await send("GET", base)).json()),
    onChanged: (cb) => d.events.onClipChanged((c) => cb(c)),
    onReopen: (cb) => d.events.onStreamOpen(cb),
    imageBytes: async (c) => {
      refuseStub(c);
      return new Uint8Array(await (await send("GET", `${base}/${encodeURIComponent(c.id)}/blob`)).arrayBuffer());
    },
    copyText: (text) => clip().writeText(text),
    copyImage: (png) => clip().write([d.makeItem(png)]),
    remove: async (id) => void (await send("DELETE", `${base}/${encodeURIComponent(id)}`)),
    clear: async () => void (await send("DELETE", base)),
  };
}

// ---- Electron ----

export type ClipContent = { text: string } | { mime: string; base64: string };
export type ClipWrite = { kind: "text"; text: string } | { kind: "image"; mime: "image/png"; base64: string };

/** window.jolt.clipboard (electron/preload.cjs; src/native/clipboard.ts). */
export interface ClipboardBridge {
  list(): Promise<Clip[]>;
  onChanged(cb: (e: ClipChange) => void): () => void;
  content(id: string): Promise<ClipContent>;
  write(p: ClipWrite): Promise<void>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function bridgeClipSource(b: ClipboardBridge): ClipSource {
  return {
    list: async () => {
      const raw = await b.list();
      return stripClipList({ clips: Array.isArray(raw) ? raw : [] });
    },
    onChanged: (cb) =>
      b.onChanged((e) => {
        const c = stripChange(e);
        if (c) cb(c);
      }),
    imageBytes: async (c) => {
      refuseStub(c);
      const r = await b.content(c.id);
      if (!("base64" in r) || typeof r.base64 !== "string") throw new Error("The clip has no picture.");
      return fromBase64(r.base64);
    },
    copyText: (text) => b.write({ kind: "text", text }),
    copyImage: (png) => b.write({ kind: "image", mime: "image/png", base64: toBase64(png) }),
    remove: (id) => b.delete(id),
    clear: () => b.clear(),
  };
}
