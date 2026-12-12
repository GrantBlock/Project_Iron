// @vitest-environment node
// T10 review round 1 (Hrongar, Planner decision): a saved chat's node is a mesh node only, by its mesh name or
// address. Loopback and this PC's computer name are refused on save, on read and on open, and such a chat never
// reaches the VNC opener or the helper. The Export zip holds the validated saved-chats.json only.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBridge, type IpcEventLike } from "./ipc";
import { createRuntime, type Runtime } from "./runtime";
import { SavedChatSchema, chatNodeProblem, isLoopbackNode } from "./savedChat";
import { createSettings, DEFAULT_SETTINGS } from "./settings";
import { createStorage } from "./host/storage";
import { createPortsService } from "./ports/service";

const URL1 = "https://claude.ai/code/session_01AbCdEf";
const chat = { id: "c1", label: "Pump", kind: "claude-code", node: "pc-2", port: 5900, chatRef: URL1, pinned: false, createdAt: "2026-12-12T08:00:00.000Z" };
const LOOPBACK = ["127.0.0.1", "127.1.2.3", "localhost", "LOCALHOST", "app.localhost", "0.0.0.0"];

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const temp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t10r-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
function hostRuntime(localNames: string[]) {
  const dir = temp();
  const userData = path.join(dir, "user-data");
  const store = createSettings({ fs, path, userData: () => userData });
  store.save({ ...DEFAULT_SETTINGS, mode: "host", port: 40000 + Math.floor(Math.random() * 20000), saveLocation: path.join(dir, "sessions") });
  const rt: Runtime = createRuntime({ fs, path, http, crypto, home: () => dir, userData: () => userData, settings: store, onEvent: () => undefined, bindAddress: "127.0.0.1", localNames: () => localNames });
  cleanups.push(() => rt.close());
  return { dir, rt };
}

describe("T10 review: a saved chat's node is a mesh node only", () => {
  it("the model refuses loopback nodes", () => {
    for (const node of LOOPBACK) {
      expect(isLoopbackNode(node), node).toBe(true);
      expect(SavedChatSchema.safeParse({ ...chat, node }).success, node).toBe(false);
    }
    for (const node of ["pc-2", "100.64.0.2", "pc-1.tail1234.ts.net"]) expect(SavedChatSchema.safeParse({ ...chat, node }).success, node).toBe(true);
    expect(chatNodeProblem("MY-PC", ["my-pc"])).toMatch(/mesh name or address/);
    expect(chatNodeProblem("pc-2", ["my-pc"])).toBeNull();
  });

  it("a synced saved-chats.json with a loopback node is refused when read; the Export zip leaves it out", () => {
    const root = temp();
    const st = createStorage({ fs, path, root });
    const s = st.create({ name: "A" });
    for (const node of ["127.0.0.1", "localhost"]) {
      writeFileSync(path.join(root, s.slug, "saved-chats.json"), JSON.stringify([{ ...chat, node }]));
      expect(() => st.getSavedChats(s.id)).toThrow(/saved-chats\.json/);
      expect(Object.keys(unzipSync(st.exportZip(s.id)!)).some((n) => n.endsWith("saved-chats.json"))).toBe(false);
    }
    expect(() => st.saveSavedChats(s.id, [{ ...chat, node: "127.0.0.1" }])).toThrow(/saved-chats\.json/);
  });

  it("the Export zip's saved-chats.json is the validated list (a raw file's extra spacing or label padding is not copied)", () => {
    const root = temp();
    const st = createStorage({ fs, path, root });
    const s = st.create({ name: "A" });
    writeFileSync(path.join(root, s.slug, "saved-chats.json"), JSON.stringify([{ ...chat, label: "  Pump  " }]));
    const zip = unzipSync(st.exportZip(s.id)!);
    const name = Object.keys(zip).find((n) => n.endsWith("saved-chats.json"))!;
    expect(strFromU8(zip[name])).toBe(`${JSON.stringify([chat], null, 2)}\n`);
  });

  it("this PC's computer name is refused on save and on read (runtime)", async () => {
    const { dir, rt } = hostRuntime(["MY-PC"]);
    await rt.apply();
    const s = await rt.sessions.create({ name: "A" });
    await expect(rt.savedChats.save(s.id, [{ ...chat, node: "my-pc" }])).rejects.toThrow(/saved-chats\.json/);
    expect(await rt.savedChats.save(s.id, [chat])).toEqual([chat]);
    // Synced from another PC (where my-pc is a fine node): refused here.
    writeFileSync(path.join(dir, "sessions", s.slug, "saved-chats.json"), JSON.stringify([{ ...chat, node: "my-pc" }]));
    await expect(rt.savedChats.list(s.id)).rejects.toThrow(/saved-chats\.json/);
  });

  it("chats.open never reaches the helper for a loopback or computer-name node, even from a list main did not check", async () => {
    for (const node of ["127.0.0.1", "localhost"]) {
      const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
      const show = vi.fn(async () => undefined);
      const chatHelper = vi.fn(() => ({ show }));
      const runtime = { savedChats: { list: async () => [{ ...chat, node }], save: async () => [] } } as unknown as Runtime;
      registerBridge({ ipcMain: { handle: (c, l) => void handlers.set(c, l) }, isTrusted: () => true, settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: (v) => v as never }, runtime, chatHelper });
      const r = (await handlers.get("shatter:chats-open")!({ senderFrame: { url: "shatter://app/" } }, "s1", "c1")) as { ok: boolean; error?: string };
      expect(r.ok, node).toBe(false);
      expect(r.error).toMatch(/tailnet/);
      expect(chatHelper).not.toHaveBeenCalled();
      expect(show).not.toHaveBeenCalled();
    }
    // The computer name: runtime.savedChats.list refuses the file, so open stops before the helper.
    const { dir, rt } = hostRuntime(["my-pc"]);
    await rt.apply();
    const s = await rt.sessions.create({ name: "A" });
    writeFileSync(path.join(dir, "sessions", s.slug, "saved-chats.json"), JSON.stringify([{ ...chat, node: "my-pc" }]));
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const show = vi.fn(async () => undefined);
    registerBridge({ ipcMain: { handle: (c, l) => void handlers.set(c, l) }, isTrusted: () => true, settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: (v) => v as never }, runtime: rt, chatHelper: () => ({ show }) });
    const r = (await handlers.get("shatter:chats-open")!({ senderFrame: { url: "shatter://app/" } }, s.id, "c1")) as { ok: boolean };
    expect(r.ok).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });

  it("never reaches the VNC opener: main finds a chat's view only as a mesh PortConnection, never loopback or the computer name", () => {
    const vpn = { state: "connected" as const, self: { name: "pc-1", address: "100.64.0.1", online: true, self: true }, nodes: [{ name: "pc-1", address: "100.64.0.1", online: true, self: true }, { name: "pc-2", address: "100.64.0.2", online: true }] };
    const ports = createPortsService({ vpn: () => vpn as never, net: { createConnection: () => { throw new Error("no scan"); } } as never, onOpen: () => undefined });
    for (const node of ["127.0.0.1", "localhost", "my-pc"]) expect(() => ports.connect("s1", node, 5900, "vnc"), node).toThrow(/tailnet/);
    expect(ports.shortcuts("s1")).toEqual([]);
    expect(ports.connect("s1", "100.64.0.1", 5900, "vnc")).toEqual({ node: "pc-1", port: 5900 });
  });
});
