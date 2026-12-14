// S2b Markdown editor (H8): the toolbar's text edits (pure) and the reads and writes the editor needs.
// Save = PUT /jolt/files/{id} with If-Match: <the etag edited from>. 412 = the file changed elsewhere: the phone's text
// goes to "<base> (phone conflict).md" next to it (POST /jolt/files; "(phone conflict 2)" when that is taken, A),
// nothing is overwritten. Netting not answering = the save waits in the outbox (`md-save` with the base etag, folder
// and name, so its 412 takes the same path). Review r1: one queued save per file (a newer save replaces the queued
// body and keeps its base etag; no direct PUT while one is queued), and the unsaved text is kept as a draft (MdDraft).
import { FileEntry, FileSaved } from "@hoard/netting-api";
import { createConflictCopy, isTransient, NettingError, type MdSavePayload } from "@hoard/netting-client";
import { appStorage, getClient } from "../client";
import { parentOf } from "./files";

export type Tool = "heading" | "bold" | "list" | "checkbox" | "link";
/** New text and the selection to put back. */
export type Edited = { text: string; start: number; end: number };

const LINE_PREFIX: Partial<Record<Tool, string>> = { heading: "## ", list: "- ", checkbox: "- [ ] " };

/** Whether `line` already carries `tool`'s marker (a checkbox line is not a plain list item). */
function hasPrefix(tool: Tool, line: string): boolean {
  if (tool === "list") return line.startsWith("- ") && !/^- \[[ xX]\] /.test(line);
  if (tool === "checkbox") return /^- \[[ xX]\] /.test(line);
  return line.startsWith(LINE_PREFIX[tool]!);
}

/** Apply a toolbar button to `text` with the textarea's selection [start, end). Bold and link wrap the selection (or
 *  insert a placeholder at the caret, selected so typing replaces it); heading, list and checkbox put their marker at
 *  the start of every line the selection touches (the caret's line without one), or take it off when every one of
 *  those lines has it already (r1 nit 4). */
export function applyTool(tool: Tool, text: string, start: number, end = start): Edited {
  const s = Math.max(0, Math.min(start, end, text.length));
  const e = Math.min(text.length, Math.max(start, end));
  const prefix = LINE_PREFIX[tool];
  if (prefix) {
    const first = text.lastIndexOf("\n", s - 1) + 1;
    const lastEnd = e > s && text[e - 1] === "\n" ? e - 1 : e; // a selection ending at a line break stops before it
    const stop = text.indexOf("\n", lastEnd) === -1 ? text.length : text.indexOf("\n", lastEnd);
    const lines = text.slice(first, stop).split("\n");
    const off = lines.every((l) => hasPrefix(tool, l));
    const marker = (l: string) => (tool === "checkbox" ? (/^- \[[ xX]\] /.exec(l)?.[0].length ?? 0) : prefix.length);
    let shiftStart = 0;
    const out = lines.map((l, i) => {
      const d = off ? -marker(l) : prefix.length;
      if (i === 0) shiftStart = d;
      return off ? l.slice(marker(l)) : prefix + l;
    });
    const joined = out.join("\n");
    const delta = joined.length - (stop - first);
    return {
      text: text.slice(0, first) + joined + text.slice(stop),
      start: Math.max(first, s + shiftStart),
      end: Math.max(first, e + delta),
    };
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

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** The new file's name, or why it can't be used (r1 nit 1). ".md" is added unless the name ends so; no slashes,
 *  control characters, leading dot, trailing dot or space, "." / "..", Windows reserved names, or a name already in
 *  the folder (`taken`, any case). */
export function checkMdName(input: string, taken: Iterable<string> = []): { name: string; error: null } | { name: ""; error: string | null } {
  const raw = input.trim();
  if (!raw) return { name: "", error: null };
  if (/[/\\]/.test(raw)) return { name: "", error: "A name can't contain / or \\." };
  if ([...raw].some((ch) => ch.charCodeAt(0) < 32)) return { name: "", error: "That name has a character Netting can't use." };
  const name = /\.md$/i.test(raw) ? raw : `${raw}.md`;
  const base = name.slice(0, -3);
  if (!base || raw === "." || raw === ".." || raw.startsWith(".")) return { name: "", error: "A name can't start with a dot." };
  if (/[. ]$/.test(base)) return { name: "", error: "A name can't end with a dot or a space." };
  if (RESERVED.test(base.split(".")[0])) return { name: "", error: "That name is reserved on Windows PCs." };
  if (name.length > 200) return { name: "", error: "That name is too long." };
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (used.has(name.toLowerCase())) return { name: "", error: `${name} is already in this folder.` };
  return { name, error: null };
}

/** The new file's name ("" when it can't be used). */
export const newMdName = (input: string, taken: Iterable<string> = []) => checkMdName(input, taken).name;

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

/** The save waiting in the outbox for this file, if any: its id, body and base etag. */
export async function queuedSave(fileId: string): Promise<{ itemId: string; body: string; etag: string } | null> {
  const item = await getClient().outbox.queuedMdSave(fileId).catch(() => null);
  if (!item) return null;
  const p = item.payload as MdSavePayload;
  return { itemId: item.id, body: p.body, etag: p.etag };
}

export type SaveResult =
  | { kind: "saved"; etag: string }
  | { kind: "conflict"; copy: FileEntry }
  | { kind: "queued"; itemId: string }
  /** A queued save was on its way: it settled first; save again with what it left (new base or the copy). */
  | { kind: "retry" }
  | { kind: "failed"; message: string };

/** Queue the save for when Netting answers again (same idempotency key, so a PUT that did land is not applied twice). */
async function queue(file: FileEntry, body: string, etag: string, key: string): Promise<SaveResult> {
  const item = await getClient().outbox.enqueue("md-save", { fileId: file.id, body, etag, folder: parentOf(file.path), name: file.name }, { idempotencyKey: key });
  return { kind: "queued", itemId: item.id };
}

/** Save `body` over the version `etag`. `offline` = Netting is known not to answer: queue at once. With a save already
 *  queued for the file, the newer body replaces it (its base etag and key stay), and nothing is sent directly. */
export async function saveText(file: FileEntry, body: string, etag: string, offline: boolean): Promise<SaveResult> {
  const c = getClient();
  const waiting = await c.outbox.queuedMdSave(file.id).catch(() => null);
  if (waiting) {
    if (await c.outbox.updateMdSave(waiting.id, body)) {
      c.outbox.wake();
      return { kind: "queued", itemId: waiting.id };
    }
    await c.outbox.settled(waiting.id); // it is being sent right now: let it land, then save again from there
    return { kind: "retry" };
  }
  const key = globalThis.crypto.randomUUID();
  if (offline) return queue(file, body, etag, key);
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
        return { kind: "conflict", copy: await createConflictCopy(c.core, { folder: parentOf(file.path), name: file.name, body, key: `${key}:conflict` }) };
      } catch (e2) {
        if (isTransient(e2)) return queue(file, body, etag, key); // the replay hits 412 again and makes the copy
        return { kind: "failed", message: "The file changed on a PC, and the conflict copy could not be made. Your text is still here." };
      }
    }
    if (isTransient(e)) return queue(file, body, etag, key);
    return { kind: "failed", message: "Netting refused the save. Your text is still here." };
  }
}

/** New .md in `folder`: created at once with an empty body. */
export function createMd(folder: string, name: string): Promise<FileEntry> {
  return getClient().request({
    method: "POST",
    path: "/jolt/files",
    body: { folder, name, body: "" },
    idempotencyKey: globalThis.crypto.randomUUID(),
    schema: FileEntry,
  });
}

// ---- MdDraft (SPEC data model: fileId, baseEtag, body, savedAt), in the client's storage (wiped by Forget) ----

export type MdDraft = { fileId: string; baseEtag: string; body: string; savedAt: number };
const draftKey = (fileId: string) => `md-draft/${fileId}`;

export async function readDraft(fileId: string): Promise<MdDraft | null> {
  try {
    const d = (await appStorage().get(draftKey(fileId))) as MdDraft | undefined;
    return d && typeof d.body === "string" && typeof d.baseEtag === "string" ? d : null;
  } catch {
    return null;
  }
}

export async function writeDraft(d: Omit<MdDraft, "savedAt">): Promise<void> {
  await appStorage()
    .set(draftKey(d.fileId), { ...d, savedAt: Date.now() } satisfies MdDraft)
    .catch(() => undefined);
}

export async function clearDraft(fileId: string): Promise<void> {
  await appStorage()
    .delete(draftKey(fileId))
    .catch(() => undefined);
}

/** Whether a draft is kept for `fileId` (the preview says so). */
export const hasDraft = async (fileId: string) => (await readDraft(fileId)) !== null;
