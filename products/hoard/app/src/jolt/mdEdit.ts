// S2b Markdown editor (H8): the toolbar's text edits (pure) and the reads and writes the editor needs.
// Save = PUT /jolt/files/{id} with If-Match: <the etag edited from>. 412 = the file changed elsewhere: the phone's text
// goes to "<base> (phone conflict).md" next to it (POST /jolt/files), nothing is overwritten. Netting not answering =
// the save waits in the outbox (`md-save` with the base etag, folder and name, so its 412 takes the same path).
import { FileEntry, FileSaved } from "@hoard/netting-api";
import { conflictCopyName, isTransient, NettingError } from "@hoard/netting-client";
import { getClient } from "../client";
import { parentOf } from "./files";

export type Tool = "heading" | "bold" | "list" | "checkbox" | "link";
/** New text and the selection to put back. */
export type Edited = { text: string; start: number; end: number };

const LINE_PREFIX: Partial<Record<Tool, string>> = { heading: "## ", list: "- ", checkbox: "- [ ] " };

/** Apply a toolbar button to `text` with the textarea's selection [start, end). Bold and link wrap the selection (or
 *  insert a placeholder at the caret, selected so typing replaces it); heading, list and checkbox put their marker at
 *  the start of the line the caret (or the selection's start) is on. */
export function applyTool(tool: Tool, text: string, start: number, end = start): Edited {
  const s = Math.max(0, Math.min(start, end, text.length));
  const e = Math.min(text.length, Math.max(start, end));
  const prefix = LINE_PREFIX[tool];
  if (prefix) {
    const line = text.lastIndexOf("\n", s - 1) + 1;
    return { text: text.slice(0, line) + prefix + text.slice(line), start: s + prefix.length, end: e + prefix.length };
  }
  const sel = text.slice(s, e);
  if (tool === "bold") {
    const inner = sel || "bold";
    return { text: `${text.slice(0, s)}**${inner}**${text.slice(e)}`, start: s + 2, end: s + 2 + inner.length };
  }
  // link: the selection becomes the link text; "url" is selected so it can be typed over.
  const label = sel || "text";
  const at = s + 1 + label.length + 2;
  return { text: `${text.slice(0, s)}[${label}](url)${text.slice(e)}`, start: at, end: at + 3 };
}

/** "W/\"abc\"" -> "abc". */
export const plainEtag = (v: string | null | undefined) => (v ?? "").replace(/^W\//, "").replace(/"/g, "");

/** The new file's name: trimmed, no slashes or control characters, ".md" added unless it already ends so. */
export function newMdName(input: string): string {
  const clean = [...input.trim()].map((ch) => (ch === "/" || ch === "\\" || ch.charCodeAt(0) < 32 ? "_" : ch)).join("").slice(0, 196);
  if (!clean) return "";
  return /\.md$/i.test(clean) ? clean : `${clean}.md`;
}

/** The file's text now and the etag of that version (GET /jolt/files/{id}); offline, the copy the body cache has. */
export async function loadText(f: Pick<FileEntry, "id" | "etag">): Promise<{ text: string; etag: string }> {
  const c = getClient();
  try {
    const r = await c.core.exchange<Uint8Array>({ path: `/jolt/files/${encodeURIComponent(f.id)}`, as: "bytes", retries: 1 });
    const etag = plainEtag(r.headers.get("etag")) || f.etag;
    await c.cache.putBody(`${f.id}@${etag}`, r.data).catch(() => false);
    return { text: new TextDecoder().decode(r.data), etag };
  } catch (e) {
    const hit = isTransient(e) ? await c.cache.getBody(`${f.id}@${f.etag}`).catch(() => undefined) : undefined;
    if (!hit) throw e;
    return { text: new TextDecoder().decode(hit), etag: f.etag };
  }
}

export type SaveResult =
  | { kind: "saved"; etag: string }
  | { kind: "conflict"; copy: FileEntry }
  | { kind: "queued"; itemId: string }
  | { kind: "failed"; message: string };

/** Make the conflict copy next to `file` with the phone's text. */
function conflictCopy(file: FileEntry, body: string, key: string): Promise<FileEntry> {
  return getClient().request({
    method: "POST",
    path: "/jolt/files",
    body: { folder: parentOf(file.path), name: conflictCopyName(file.name), body },
    idempotencyKey: `${key}:conflict`,
    schema: FileEntry,
  });
}

/** Queue the save for when Netting answers again (same idempotency key, so a PUT that did land is not applied twice). */
async function queue(file: FileEntry, body: string, etag: string, key: string): Promise<SaveResult> {
  const item = await getClient().outbox.enqueue("md-save", { fileId: file.id, body, etag, folder: parentOf(file.path), name: file.name }, { idempotencyKey: key });
  return { kind: "queued", itemId: item.id };
}

/** Save `body` over the version `etag`. `offline` = Netting is known not to answer: queue at once. */
export async function saveText(file: FileEntry, body: string, etag: string, offline: boolean): Promise<SaveResult> {
  const key = globalThis.crypto.randomUUID();
  if (offline) return queue(file, body, etag, key);
  const c = getClient();
  try {
    const r = await c.request({
      method: "PUT",
      path: `/jolt/files/${encodeURIComponent(file.id)}`,
      body,
      headers: { "content-type": "text/markdown; charset=utf-8", "if-match": etag },
      idempotencyKey: key,
      retries: 1,
      schema: FileSaved,
    });
    return { kind: "saved", etag: r.etag };
  } catch (e) {
    if (e instanceof NettingError && e.status === 412) {
      try {
        return { kind: "conflict", copy: await conflictCopy(file, body, key) };
      } catch (e2) {
        if (isTransient(e2)) return queue(file, body, etag, key); // the replay hits 412 again and makes the copy
        return { kind: "failed", message: "The file changed on a PC, and the conflict copy could not be made. Your text is still here." };
      }
    }
    if (isTransient(e)) return queue(file, body, etag, key);
    return { kind: "failed", message: "Netting refused the save. Your text is still here." };
  }
}

/** New .md in `folder`: created at once with an empty body (a taken name gets Netting's " (2)"). */
export function createMd(folder: string, name: string): Promise<FileEntry> {
  return getClient().request({
    method: "POST",
    path: "/jolt/files",
    body: { folder, name, body: "" },
    idempotencyKey: globalThis.crypto.randomUUID(),
    schema: FileEntry,
  });
}
