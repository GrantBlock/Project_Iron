// @vitest-environment node
// T7 (Hrongar): the main process's Shared sync (hostSync.ts) with real http, crypto and a temp folder, and a fake OS
// encryption: a host without a password does not start and says so; with one it serves; a Connected PC stores the password
// only encrypted; a saved Shared thread reaches the host without this PC's own shot references.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { drainPending } from "../../../../../packages/scope";
import { CANNOT_ENCRYPT, createHostSync, hostBaseUrl, hostCopy, KEY_FILE, NO_HOST_PASSWORD, PASSWORD_RULE } from "./hostSync";
import { DEFAULT_SETTINGS, type FragSettings } from "./settings";
import type { Thread } from "./threads";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  drainPending();
});
const tmp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-hostsync-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const secrets = (available = true, backend = "gnome_libsecret") => ({
  getSelectedStorageBackend: () => backend,
  isEncryptionAvailable: () => available,
  encryptString: (t: string) => Buffer.from(`enc:${Buffer.from(t).toString("base64")}`),
  decryptString: (b: Uint8Array) => Buffer.from(Buffer.from(b).toString().slice(4), "base64").toString(),
});
function make(settings: FragSettings, opts: { encrypt?: boolean; backend?: string; dir?: string; http?: typeof http } = {}) {
  const dir = opts.dir ?? tmp();
  const s = createHostSync({ settings: () => settings, http: opts.http ?? http, crypto, fs: fs as never, path, userData: () => dir, pcName: () => "PC-T", secrets: secrets(opts.encrypt ?? true, opts.backend), pollMs: 100 });
  cleanups.push(() => s.stop());
  return { s, dir };
}
const until = async (f: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!f()) {
    if (Date.now() - t0 > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
};
const thread = (over: Partial<Thread> = {}): Thread => ({
  id: "session-1",
  title: "Session 1",
  scope: "shared",
  ownerPc: "PC-T",
  updatedAt: "2026-12-12T10:00:00.000Z",
  current: null,
  shots: [],
  messages: [{ id: "m1", role: "grant", text: "Why?", at: 1, localImagePath: "/ud/Local/captures/a.png" }],
  localShots: [{ id: "s1", name: "Shot 1", path: "/ud/Local/captures/a.png", takenAt: "t" }],
  ...over,
});

describe("hostSync", () => {
  it("Frag host without an access password: no server, and the status says so", async () => {
    const { s } = make({ ...DEFAULT_SETTINGS, port: 0 });
    await s.apply();
    expect(s.port()).toBeNull();
    expect(s.status().state).toBe("waiting");
    expect(s.status().detail).toContain(NO_HOST_PASSWORD);
  });

  it("with a password the host serves on the port (only its hash is kept), and a Connected PC syncs a saved Shared thread", async () => {
    const host = make({ ...DEFAULT_SETTINGS, port: 0 });
    await host.s.setPassword("bench-pw");
    const access = fs.readFileSync(path.join(host.dir, "access.json"), "utf8");
    expect(access).toMatch(/scrypt\$/);
    expect(access).not.toContain("bench-pw");
    const port = host.s.port();
    expect(port).toBeGreaterThan(0);

    const pc = make({ ...DEFAULT_SETTINGS, mode: "connected", host: "127.0.0.1", port: port! });
    await pc.s.setPassword("bench-pw");
    expect(fs.readFileSync(path.join(pc.dir, KEY_FILE)).toString()).not.toContain("bench-pw");
    pc.s.saved(thread());
    await until(() => host.s.list().some((t) => t.id === "session-1"));
    const onHost = JSON.parse(fs.readFileSync(path.join(host.dir, "Frag", "Shared", "session-1", "thread.json"), "utf8"));
    expect(onHost.localShots).toBeUndefined();
    expect(JSON.stringify(onHost)).not.toContain("localImagePath");
    await until(() => pc.s.status().state === "connected" && pc.s.status().queued === 0);
  });

  it("a Connected PC refuses to store the password when the OS cannot encrypt", async () => {
    const { s, dir } = make({ ...DEFAULT_SETTINGS, mode: "connected", host: "127.0.0.1" }, { encrypt: false });
    await expect(s.setPassword("password-1")).rejects.toThrow(CANNOT_ENCRYPT);
    expect(fs.existsSync(path.join(dir, KEY_FILE))).toBe(false);
  });

  it("a Connected PC without a host address waits and keeps the queue", async () => {
    const { s } = make({ ...DEFAULT_SETTINGS, mode: "connected", host: "" });
    await s.apply();
    s.saved(thread());
    await until(() => s.status().queued === 1);
    expect(s.status().state).toBe("waiting");
    expect(s.status().detail).toMatch(/waiting for host/);
    s.saved(thread({ scope: "local" })); // Make local: out of the queue
    expect(s.status().queued).toBe(0);
  });

  it("hostCopy and hostBaseUrl", () => {
    const c = hostCopy({ ...thread(), closed: true });
    expect(c).not.toHaveProperty("localShots");
    expect(c).not.toHaveProperty("closed");
    expect(c.messages[0]).not.toHaveProperty("localImagePath");
    expect(hostBaseUrl("100.64.0.9", 3700)).toBe("http://100.64.0.9:3700");
    expect(hostBaseUrl("http://host-pc/", 3700)).toBe("http://host-pc:3700");
    expect(hostBaseUrl("fd7a::1", 3700)).toBe("http://[fd7a::1]:3700");
  });

  it("review round 1: a weak or non-ASCII password and the basic_text backend are refused with a plain message", async () => {
    const host = make({ ...DEFAULT_SETTINGS, port: 0 });
    for (const bad of ["short", "pässwörd-long", "emoji-😀-pass", "x".repeat(257)]) await expect(host.s.setPassword(bad)).rejects.toThrow(PASSWORD_RULE);
    const { s, dir } = make({ ...DEFAULT_SETTINGS, mode: "connected", host: "127.0.0.1" }, { backend: "basic_text" });
    await expect(s.setPassword("password-1")).rejects.toThrow(CANNOT_ENCRYPT);
    expect(fs.existsSync(path.join(dir, KEY_FILE))).toBe(false);
  });

  it("review round 1: apply() restarts only when the mode, port, host or password changed", async () => {
    let servers = 0;
    const counting = { createServer: ((...a: Parameters<typeof http.createServer>) => (servers++, http.createServer(...a))) as typeof http.createServer } as typeof http;
    const settings = { ...DEFAULT_SETTINGS, port: 0 };
    const { s } = make(settings, { http: counting });
    await s.setPassword("bench-pw-1");
    expect(servers).toBe(1);
    await s.apply();
    await s.apply();
    expect(servers).toBe(1);
    await s.setPassword("bench-pw-2");
    expect(servers).toBe(2);
  });

  it("review round 1: a Shared thread goes to the host under its Shared id with file names only; a closed one never comes back", async () => {
    const host = make({ ...DEFAULT_SETTINGS, port: 0 });
    await host.s.setPassword("bench-pw-1");
    const pc = make({ ...DEFAULT_SETTINGS, mode: "connected", host: "127.0.0.1", port: host.s.port()! });
    await pc.s.setPassword("bench-pw-1");
    pc.s.saved(thread({ sharedId: "shared-abc123def", shots: [{ id: "s1", name: "Shot 1", path: "C:\\Users\\g\\Frag\\Local\\captures\\a.png", takenAt: "t" }], messages: [{ id: "m1", role: "grant", text: "q", at: 1, imagePath: "/ud/Local/captures/a.png" }] }));
    await until(() => pc.s.list().some((t) => t.id === "shared-abc123def"));
    const file = path.join(host.dir, "Frag", "Shared", "shared-abc123def", "thread.json");
    const onHost = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const p of [...onHost.shots.map((x: { path: string }) => x.path), ...onHost.messages.map((m: { imagePath?: string }) => m.imagePath ?? "")]) expect(p).not.toMatch(/[\\/]/);
    expect(fs.existsSync(path.join(host.dir, "Frag", "Shared", "session-1"))).toBe(false);
    pc.s.saved(thread({ sharedId: "shared-abc123def", closed: true }));
    expect(pc.s.list().some((t) => t.id === "shared-abc123def")).toBe(false);
    await pc.s.stop();
    const again = make({ ...DEFAULT_SETTINGS, mode: "connected", host: "127.0.0.1", port: host.s.port()! }, { dir: pc.dir });
    await again.s.apply();
    await until(() => again.s.status().state === "connected");
    expect(again.s.list().some((t) => t.id === "shared-abc123def")).toBe(false);
  });
});
