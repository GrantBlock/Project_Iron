// T10: the helper request (D25). Opening a saved chat asks the Shatter helper on the chat's PC to bring the chat
// window or URL to the front. The caller starts the VNC session either way; without a helper (or with a failing or
// silent one) the VNC desktop simply stays as it is (R9). The adapter is injected (a fake in the tests); no Electron.
//
// The chatRef is checked again here (parseChatRef), even though the model checked it: a chat synced from another PC
// must never make a helper open an arbitrary URL or program. The request carries type, node, kind and chatRef only.
import { parseChatRef, type ChatKind, type SavedChat } from "../savedChat";

export interface ChatRequest {
  type: "show-chat";
  node: string;
  kind: ChatKind;
  chatRef: string;
}

/** Talks to the helper on request.node. */
export interface ChatWindowAdapter {
  show(request: ChatRequest): Promise<void>;
}

export type ChatOpenResult = { ok: true; mode: "helper" } | { ok: false; mode: "desktop"; reason: "no-helper" | "invalid-chat-ref" | "helper-error"; error: string };

/** A helper that does not answer within this long is given up on (A). */
export const HELPER_TIMEOUT_MS = 5000;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createChatOpener(deps: { adapter: ChatWindowAdapter | null; timeoutMs?: number }) {
  const timeoutMs = deps.timeoutMs ?? HELPER_TIMEOUT_MS;
  return {
    async open(chat: SavedChat): Promise<ChatOpenResult> {
      const r = parseChatRef(chat?.kind, chat?.chatRef);
      if (!r.ok) return { ok: false, mode: "desktop", reason: "invalid-chat-ref", error: `Shatter did not pass this chat reference to the helper: ${r.error}` };
      const node = String(chat.node);
      if (!deps.adapter) return { ok: false, mode: "desktop", reason: "no-helper", error: `No Shatter helper answers on ${node}, so the VNC session shows the desktop. Bring the chat to the front by hand.` };
      const request: ChatRequest = { type: "show-chat", node, kind: chat.kind, chatRef: r.chatRef };
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(() => deps.adapter!.show(request)),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`the Shatter helper on ${node} did not answer within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
          }),
        ]);
        return { ok: true, mode: "helper" };
      } catch (e) {
        return { ok: false, mode: "desktop", reason: "helper-error", error: `The Shatter helper on ${node} could not bring the chat to the front (${errText(e)}), so the VNC session shows the desktop.` };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Tests only (SHATTER_FAKE_CHAT_HELPER=<file>, SHATTER_E2E=1): one JSON line per request, nothing opened. */
export function logChatAdapter(append: (file: string, line: string) => void, file: string): ChatWindowAdapter {
  return {
    async show(request) {
      append(file, `${JSON.stringify({ type: request.type, node: request.node, kind: request.kind, chatRef: request.chatRef })}\n`);
    },
  };
}

/** This PC's helper on Windows (A): a Claude Code chat opens its checked claude.ai link in the default browser
 *  (openExternal); nothing else is opened, run or focused yet (Agent Chat windows: refused, the desktop stays). */
export function localChatAdapter(deps: { openExternal(url: string): Promise<void> }): ChatWindowAdapter {
  return {
    async show(request) {
      const r = parseChatRef(request.kind, request.chatRef);
      if (!r.ok) throw new Error(r.error);
      if (request.kind !== "claude-code") throw new Error("this helper cannot bring an Agent Chat window to the front yet");
      await deps.openExternal(r.chatRef);
    },
  };
}
