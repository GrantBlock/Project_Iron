// H9 (Stretch): send a text clip from the phone. Always through the outbox (kind `clip`, one idempotency key per
// clip): online it goes out at once, offline it waits and replays once on reconnect. The text never goes to the
// state hook, the console or the cache; only the outbox holds it until the server answers.
import type { Outbox } from "@hoard/netting-client";
import { getClient } from "../client";

/** 64 KB of text (A): 65536 characters is accepted, 65537 refused. */
export const CLIP_MAX_CHARS = 64 * 1024;

export type ClipCheck = { ok: true; text: string } | { ok: false; why: "empty" | "too-long" };

/** Whitespace-only counts as empty. The text is sent as typed (not trimmed). */
export function checkClip(text: string): ClipCheck {
  if (!text.trim()) return { ok: false, why: "empty" };
  if (text.length > CLIP_MAX_CHARS) return { ok: false, why: "too-long" };
  return { ok: true, text };
}

export type SendResult = "sent" | "queued" | "rejected";

/** How long a reachable server gets to take a clip before the app says it is queued. */
const SENT_WAIT_MS = 5000;

/** Where an outbox item is now: still waiting, refused for good, or gone (sent). */
async function where(outbox: Outbox, id: string): Promise<"pending" | "rejected" | "gone"> {
  const it = (await outbox.list()).find((i) => i.id === id);
  return !it ? "gone" : it.state === "rejected" ? "rejected" : "pending";
}

/** Enqueue the clip, then report whether the server took it (sent), it waits in the outbox (queued), or the
 *  server refused it (rejected). Call only with text `checkClip` accepted. */
export async function sendClip(text: string, opts: { waitMs?: number } = {}): Promise<SendResult> {
  const outbox = getClient().outbox;
  const item = await outbox.enqueue("clip", { type: "text", body: text });
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "queued";
  const r = await outbox.flush();
  let now = await where(outbox, item.id);
  if (now !== "pending") return now === "gone" ? "sent" : "rejected";
  if (r.blocked) return "queued";
  // A pass that started before this clip was enqueued: wait for the loop to reach it.
  return new Promise<SendResult>((resolve) => {
    let done = false;
    const finish = (v: SendResult) => {
      if (done) return;
      done = true;
      off();
      window.clearTimeout(t);
      resolve(v);
    };
    const check = async () => {
      now = await where(outbox, item.id).catch(() => "pending" as const);
      if (now !== "pending") finish(now === "gone" ? "sent" : "rejected");
    };
    const off = outbox.onChange(() => void check());
    const t = window.setTimeout(() => finish("queued"), opts.waitMs ?? SENT_WAIT_MS);
    void check();
  });
}

/** Paste is offered only where the browser can read the clipboard. */
export const canPaste = () => typeof navigator !== "undefined" && typeof navigator.clipboard?.readText === "function";
