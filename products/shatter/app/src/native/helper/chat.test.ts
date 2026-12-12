// @vitest-environment node
// T10 acceptance (Lydia, written before the code): the helper request. Opening a saved chat asks the Shatter helper on the
// chat's PC to bring the chat window or URL to the front (D25). The helper is an adapter (a fake in the tests); without a
// helper the VNC session still opens the desktop (R9).
//
// What the app must provide, module `src/native/helper/chat.ts` (main process, adapter injected, no Electron import):
//   ChatRequest = { type: "show-chat"; node: string; kind: "claude-code" | "agent-chat"; chatRef: string }   exactly these keys
//   ChatWindowAdapter = { show(request: ChatRequest): Promise<void> }     talks to the helper on request.node
//   createChatOpener(deps: { adapter: ChatWindowAdapter | null }): { open(chat: SavedChat): Promise<ChatOpenResult> }
//   ChatOpenResult = { ok: true; mode: "helper" }
//                  | { ok: false; mode: "desktop"; reason: "no-helper" | "invalid-chat-ref" | "helper-error"; error: string }
//   Rules (A):
//   - open never throws. The result is only about the helper step; the caller starts the VNC session either way ("desktop"
//     means: leave the VNC desktop as it is).
//   - The chatRef is checked again here with parseChatRef (src/native/savedChat.ts) even though the model checked it: a chat
//     synced from another PC must never make the helper open an arbitrary URL or program. A bad one: adapter.show is never
//     called, reason "invalid-chat-ref".
//   - The request carries only type, node, kind, chatRef: no label, port, id, command, arguments or extra fields.
//   - adapter null: reason "no-helper". adapter.show rejecting (or taking longer than 5 s (A)): reason "helper-error" with its message.
import { describe, expect, it, vi } from "vitest";
import { createChatOpener } from "./chat";
import type { SavedChat } from "../savedChat";

const chat: SavedChat = { id: "c1", label: "Pump HMI chat", kind: "claude-code", node: "pc-2", port: 5900, chatRef: "https://claude.ai/code/session_01AbCdEf", pinned: false, createdAt: "2026-12-12T08:00:00.000Z" };

describe("chat helper request", () => {
  it("asks the helper on the chat's node to show the chatRef, with nothing else", async () => {
    const adapter = { show: vi.fn(async () => undefined) };
    const r = await createChatOpener({ adapter }).open(chat);
    expect(r).toEqual({ ok: true, mode: "helper" });
    expect(adapter.show).toHaveBeenCalledTimes(1);
    expect(adapter.show).toHaveBeenCalledWith({ type: "show-chat", node: "pc-2", kind: "claude-code", chatRef: "https://claude.ai/code/session_01AbCdEf" });
    expect(Object.keys((adapter.show.mock.calls[0] as unknown as [object])[0]).sort()).toEqual(["chatRef", "kind", "node", "type"]);
  });

  it("sends an Agent Chat id as a plain id", async () => {
    const adapter = { show: vi.fn(async () => undefined) };
    await createChatOpener({ adapter }).open({ ...chat, kind: "agent-chat", chatRef: "chat_9f3A-21" });
    expect(adapter.show).toHaveBeenCalledWith({ type: "show-chat", node: "pc-2", kind: "agent-chat", chatRef: "chat_9f3A-21" });
  });

  it("never passes an invalid chatRef on (a chat synced from another PC)", async () => {
    for (const bad of ["https://evil.example/code/session_01", "calc.exe", "file:///C:/Windows/System32/cmd.exe", "https://claude.ai@evil.example/code/abcd1234"]) {
      const adapter = { show: vi.fn(async () => undefined) };
      const r = await createChatOpener({ adapter }).open({ ...chat, chatRef: bad });
      expect(r, bad).toMatchObject({ ok: false, mode: "desktop", reason: "invalid-chat-ref" });
      expect(adapter.show, bad).not.toHaveBeenCalled();
    }
    const adapter = { show: vi.fn(async () => undefined) };
    const r = await createChatOpener({ adapter }).open({ ...chat, kind: "agent-chat", chatRef: "https://claude.ai/code/abcd1234" });
    expect(r).toMatchObject({ ok: false, reason: "invalid-chat-ref" });
    expect(adapter.show).not.toHaveBeenCalled();
  });

  it("without a helper the answer is the desktop (R9)", async () => {
    const r = await createChatOpener({ adapter: null }).open(chat);
    expect(r).toMatchObject({ ok: false, mode: "desktop", reason: "no-helper" });
    expect((r as { error: string }).error.length).toBeGreaterThan(0);
  });

  it("a failing helper falls back to the desktop and never throws", async () => {
    const adapter = { show: vi.fn(async () => { throw new Error("helper pc-2 refused: no such window"); }) };
    const r = await createChatOpener({ adapter }).open(chat);
    expect(r).toMatchObject({ ok: false, mode: "desktop", reason: "helper-error" });
    expect((r as { error: string }).error).toContain("no such window");
  });

  it("a helper that never answers gives up after 5 s (A)", async () => {
    vi.useFakeTimers();
    try {
      const adapter = { show: vi.fn(() => new Promise<void>(() => undefined)) };
      const p = createChatOpener({ adapter }).open(chat);
      await vi.advanceTimersByTimeAsync(5100);
      await expect(p).resolves.toMatchObject({ ok: false, mode: "desktop", reason: "helper-error" });
    } finally {
      vi.useRealTimers();
    }
  });
});
