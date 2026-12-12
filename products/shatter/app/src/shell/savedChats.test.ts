// T10 (Hrongar): the Save chat dialog's check and the browser build's stored chats.
import { describe, expect, it } from "vitest";
import { checkChatInput, readStoredChats } from "./savedChats";

const nodes = [
  { name: "pc-1", address: "100.64.0.1", online: true },
  { name: "pc-2", address: "100.64.0.2", online: true },
];
const URL1 = "https://claude.ai/code/session_01AbCdEf";
const o = { nodes, defaultPort: 5901 };

describe("checkChatInput", () => {
  it("takes a mesh node by name or address (kept by its name) and a bare node's default port", () => {
    expect(checkChatInput({ name: " Pump ", kind: "claude-code", nodePort: "100.64.0.2:5900", chatRef: URL1 }, o)).toEqual({ ok: true, label: "Pump", kind: "claude-code", node: "pc-2", port: 5900, chatRef: URL1 });
    expect(checkChatInput({ name: "A", kind: "agent-chat", nodePort: "pc-2", chatRef: "chat_1" }, o)).toMatchObject({ ok: true, port: 5901 });
  });
  it("refuses an empty name, a node off the mesh, a bad port and a bad chat reference", () => {
    expect(checkChatInput({ name: " ", kind: "claude-code", nodePort: "pc-2", chatRef: URL1 }, o).ok).toBe(false);
    expect(checkChatInput({ name: "A", kind: "claude-code", nodePort: "evil.example:5900", chatRef: URL1 }, o)).toMatchObject({ ok: false, error: expect.stringMatching(/tailnet/) });
    expect(checkChatInput({ name: "A", kind: "claude-code", nodePort: "pc-2:0", chatRef: URL1 }, o).ok).toBe(false);
    expect(checkChatInput({ name: "A", kind: "claude-code", nodePort: "pc-2", chatRef: "https://evil.example/code/abcd" }, o)).toMatchObject({ ok: false, error: expect.stringMatching(/chat reference/i) });
  });
  it("review: refuses loopback; this PC goes by its mesh name or address", () => {
    for (const nodePort of ["127.0.0.1:5900", "localhost:5900", "127.0.0.2"]) expect(checkChatInput({ name: "A", kind: "claude-code", nodePort, chatRef: URL1 }, o).ok, nodePort).toBe(false);
    expect(checkChatInput({ name: "A", kind: "claude-code", nodePort: "100.64.0.1:5900", chatRef: URL1 }, o)).toMatchObject({ ok: true, node: "pc-1" });
  });
});

describe("readStoredChats", () => {
  it("drops unsafe or broken entries and keeps the good ones", () => {
    const good = { id: "c1", label: "Fine", kind: "claude-code", node: "pc-2", port: 5900, chatRef: URL1, pinned: false, createdAt: "2026-12-12T08:00:00.000Z" };
    const raw = JSON.stringify({ s1: [good, { ...good, id: "c2", chatRef: "calc.exe" }, { ...good }], s2: "x" });
    expect(readStoredChats(raw)).toEqual({ s1: [good] });
    expect(readStoredChats("{ bad")).toEqual({});
  });
});
