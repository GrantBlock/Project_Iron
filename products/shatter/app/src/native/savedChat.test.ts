// @vitest-environment node
// T10 acceptance (Lydia, written before the code): the SavedChat zod model and the chatRef check.
//
// What the app must provide, module `src/native/savedChat.ts` (shared by main and renderer, like session.ts):
//   ChatKind = "claude-code" | "agent-chat"
//   SavedChatSchema (zod, strict: an unknown key is refused): {
//     id: string (1..64, no "/" or "\"),  label: string (trimmed, 1..120),  kind: ChatKind,
//     node: string (1..253, a node name or address; no whitespace, "/" or "@"),  port: integer 1..65535,
//     chatRef: string (valid for its kind, see below),  pinned: boolean,  createdAt: ISO date-time string }
//   SavedChatsSchema = z.array(SavedChatSchema)
//   parseChatRef(kind, value): { ok: true; chatRef: string } | { ok: false; error: string }
//
// chatRef (A): a saved chat can arrive from another PC (it is stored on the host and synced), so the Shatter helper must
// never be handed an arbitrary URL, path or program. Only these shapes are valid; everything else is refused, and the value is
// compared as typed (no trimming, no case or URL normalisation that could let a second spelling through):
//   - kind "claude-code": a Claude session URL: `https://claude.ai/code/<id>` or `https://claude.ai/chat/<id>`, scheme https,
//     host exactly claude.ai (no port, no user:password, no query, no fragment, no trailing slash), <id> = 4..128 of A-Z a-z 0-9 _ -
//   - kind "agent-chat": a plain chat id of 1..128 of A-Z a-z 0-9 _ - (nothing else, no dots, slashes, spaces)
//   - at most 2048 characters in all.
import { describe, expect, it } from "vitest";
import { SavedChatSchema, SavedChatsSchema, parseChatRef } from "./savedChat";

const good = { id: "c1", label: "Pump HMI chat", kind: "claude-code", node: "pc-2", port: 5900, chatRef: "https://claude.ai/code/session_01AbCdEf", pinned: false, createdAt: "2026-12-12T08:00:00.000Z" };

describe("SavedChat model", () => {
  it("accepts a Claude Code chat and an Agent Chat chat", () => {
    expect(SavedChatSchema.parse(good)).toEqual(good);
    const agent = { ...good, id: "c2", kind: "agent-chat", chatRef: "chat_9f3A-21" };
    expect(SavedChatSchema.parse(agent)).toEqual(agent);
    expect(SavedChatsSchema.parse([good, agent])).toHaveLength(2);
    expect(SavedChatsSchema.parse([])).toEqual([]);
  });

  it("refuses a bad field, naming nothing silently (no coercion)", () => {
    const bad: Record<string, unknown>[] = [
      { ...good, id: "" },
      { ...good, id: "a/b" },
      { ...good, label: "   " },
      { ...good, label: "x".repeat(121) },
      { ...good, kind: "web" },
      { ...good, node: "" },
      { ...good, node: "pc 2" },
      { ...good, node: "grant@pc-2" },
      { ...good, port: 0 },
      { ...good, port: 65536 },
      { ...good, port: 59.5 },
      { ...good, port: "5900" },
      { ...good, pinned: "yes" },
      { ...good, createdAt: "yesterday" },
      { ...good, extra: 1 },
    ];
    for (const b of bad) expect(SavedChatSchema.safeParse(b).success, JSON.stringify(b)).toBe(false);
    const noRef: Record<string, unknown> = { ...good };
    delete noRef.chatRef;
    expect(SavedChatSchema.safeParse(noRef).success).toBe(false);
  });

  it("trims the label (A) and refuses a chatRef the kind does not allow", () => {
    expect(SavedChatSchema.parse({ ...good, label: "  Pump  " }).label).toBe("Pump");
    expect(SavedChatSchema.safeParse({ ...good, chatRef: "C:\\Windows\\System32\\calc.exe" }).success).toBe(false);
    expect(SavedChatSchema.safeParse({ ...good, kind: "agent-chat", chatRef: "https://claude.ai/code/abcd1234" }).success).toBe(false);
    expect(SavedChatsSchema.safeParse([good, { ...good, id: "c2", chatRef: "calc.exe" }]).success).toBe(false);
  });
});

describe("chatRef check", () => {
  it("accepts https claude.ai session URLs for Claude Code", () => {
    for (const ref of ["https://claude.ai/code/session_01AbCdEf", "https://claude.ai/chat/0b9c1e52-6f1a-4c33-9d1e-aa11bb22cc33", "https://claude.ai/code/abcd"]) {
      expect(parseChatRef("claude-code", ref), ref).toEqual({ ok: true, chatRef: ref });
    }
  });

  it("accepts a plain chat id for Agent Chat", () => {
    for (const ref of ["a", "chat_9f3A-21", "0b9c1e52-6f1a-4c33-9d1e-aa11bb22cc33", "x".repeat(128)]) {
      expect(parseChatRef("agent-chat", ref), ref).toEqual({ ok: true, chatRef: ref });
    }
  });

  it("refuses every URL that is not exactly an https claude.ai session URL", () => {
    const refused = [
      "http://claude.ai/code/session_01AbCdEf", // not https
      "https://claude.ai.evil.example/code/session_01",
      "https://evil.example/claude.ai/code/session_01",
      "https://evil.example/code/session_01",
      "https://claude.ai@evil.example/code/session_01", // the real host is evil.example
      "https://user:pw@claude.ai/code/session_01",
      "https://claude.ai:8443/code/session_01",
      "https://www.claude.ai/code/session_01",
      "https://CLAUDE.AI/code/session_01", // compared as typed, no second spelling
      "https://clаude.ai/code/session_01", // Cyrillic a
      "https://claude.ai/code/session_01?next=https://evil.example",
      "https://claude.ai/code/session_01#x",
      "https://claude.ai/code/session_01/",
      "https://claude.ai/code/../settings",
      "https://claude.ai/code/%2e%2e/settings",
      "https://claude.ai/code/",
      "https://claude.ai/code/abc", // id shorter than 4
      "https://claude.ai/settings/account",
      "https://claude.ai/code/session_01\n",
      " https://claude.ai/code/session_01",
      "https://claude.ai/code/session 01",
      `https://claude.ai/code/${"a".repeat(129)}`,
      "javascript:alert(1)",
      "file:///C:/Windows/System32/calc.exe",
      "ms-msdt:/id PCWDiagnostic",
      "vnc://pc-2:5900",
      "\\\\evil\\share\\x.exe",
      "claude://code/session_01",
      "",
    ];
    for (const ref of refused) {
      const r = parseChatRef("claude-code", ref);
      expect(r.ok, JSON.stringify(ref)).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
    }
  });

  it("refuses a chat id that could be a path, a program, an option or a URL", () => {
    const refused = ["", "a b", "../x", "a/b", "a\\b", "-rf", "a;b", "a&b", "a|b", "$(x)", "`x`", "calc.exe", "C:\\x", "https://claude.ai/code/abcd1234", "a\n", "é", "x".repeat(129)];
    for (const ref of refused) expect(parseChatRef("agent-chat", ref).ok, JSON.stringify(ref)).toBe(false);
  });

  it("refuses a plain id for Claude Code (A) and a value over 2048 characters", () => {
    expect(parseChatRef("claude-code", "session_01AbCdEf").ok).toBe(false);
    expect(parseChatRef("claude-code", `https://claude.ai/code/${"a".repeat(2100)}`).ok).toBe(false);
    expect(parseChatRef("agent-chat", "a".repeat(2100)).ok).toBe(false);
  });

  it("refuses a non-string without throwing", () => {
    for (const v of [undefined, null, 5, {}, ["a"]]) expect(parseChatRef("agent-chat", v as unknown as string).ok).toBe(false);
  });
});
