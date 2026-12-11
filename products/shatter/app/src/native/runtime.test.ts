// @vitest-environment node
// T2 (Hrongar): the main process's sessions by the settings: the host server starts only with an access password,
// the save location decides the folder, and a Connected PC goes through the host.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, saveLocationOf, type Runtime, type RuntimeEvent } from "./runtime";
import { createSettings, DEFAULT_SETTINGS } from "./settings";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const temp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-runtime-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
/** A stand-in for Electron's safeStorage (reversible, not secure: tests only). */
const secrets = { isAvailable: () => true, encrypt: (t: string) => new TextEncoder().encode(`enc:${t}`), decrypt: (d: Uint8Array) => new TextDecoder().decode(d).slice(4) };

function pc(settings: Record<string, unknown>) {
  const dir = temp();
  const userData = path.join(dir, "user-data");
  const store = createSettings({ fs, path, userData: () => userData });
  store.save({ ...DEFAULT_SETTINGS, ...settings });
  const events: RuntimeEvent[] = [];
  const rt: Runtime = createRuntime({ fs, path, http, crypto, home: () => path.join(dir, "home"), userData: () => userData, settings: store, secrets, onEvent: (e) => events.push(e), bindAddress: "127.0.0.1", retryMs: 50 });
  cleanups.push(() => rt.close());
  return { dir, userData, store, rt, events };
}

describe("runtime", () => {
  it("saveLocationOf: empty = <home>/Shatter/sessions; otherwise the setting", () => {
    expect(saveLocationOf({ ...DEFAULT_SETTINGS }, "/h", path.posix)).toBe("/h/Shatter/sessions");
    expect(saveLocationOf({ ...DEFAULT_SETTINGS, saveLocation: "/data/s" }, "/h", path.posix)).toBe("/data/s");
  });

  it("host mode: sessions in the save location; no server until a password is set; the password is only a hash", async () => {
    const port = 40000 + Math.floor(Math.random() * 20000);
    const host = pc({ mode: "host", port, saveLocation: "" });
    expect(await host.rt.apply()).toMatchObject({ mode: "host", server: "no-password", hasPassword: false });
    const s = await host.rt.sessions.create({ name: "Here" });
    expect(fs.existsSync(path.join(host.dir, "home", "Shatter", "sessions", "here", "session.json"))).toBe(true);
    expect(host.events).toEqual([{ type: "session-created", session: s }]);
    expect(await host.rt.sessions.update(s.id, { pinned: true })).toMatchObject({ pinned: true });
    await expect(host.rt.sessions.update("nope", { pinned: true })).rejects.toThrow(/not on the Shatter host/);

    const st = await host.rt.setPassword("pw-123");
    expect(st).toMatchObject({ server: "listening", port, hasPassword: true });
    const stored = fs.readFileSync(path.join(host.userData, "access.json"), "utf8");
    expect(stored).not.toContain("pw-123");
    expect(fs.readFileSync(path.join(host.dir, "home", "Shatter", "sessions", "here", "session.json"), "utf8")).not.toContain("scrypt");

    // A Connected PC with the password sees the host's sessions and its own changes reach the host's window.
    const conn = pc({ mode: "connected", host: "127.0.0.1", port });
    expect(await conn.rt.apply()).toMatchObject({ mode: "connected", hasPassword: false });
    await expect(conn.rt.sessions.list()).rejects.toThrow(/access password/);
    await conn.rt.setPassword("pw-123");
    expect((await conn.rt.sessions.list()).map((x) => x.id)).toEqual([s.id]);
    const made = await conn.rt.sessions.create({ name: "From PC 2" });
    await expect.poll(() => host.events.some((e) => e.type === "session-created" && e.session.id === made.id)).toBe(true);
    await expect.poll(() => conn.events.some((e) => e.type === "session-created" && e.session.id === made.id)).toBe(true);

    // The host's server goes away and comes back: the Connected PC reconnects and asks its window to list again.
    await host.rt.setPassword("");
    await host.rt.setPassword("pw-123");
    await expect.poll(() => conn.events.some((e) => e.type === "resync"), { timeout: 5000 }).toBe(true);

    // Moving the save location moves where new sessions go.
    host.store.save({ ...host.store.get(), saveLocation: path.join(host.dir, "elsewhere") });
    await host.rt.apply();
    await host.rt.sessions.create({ name: "There" });
    expect(fs.existsSync(path.join(host.dir, "elsewhere", "there", "session.json"))).toBe(true);
  });

  it("a Connected PC refuses to store the password without OS encryption", async () => {
    const dir = temp();
    const store = createSettings({ fs, path, userData: () => dir });
    store.save({ ...DEFAULT_SETTINGS, mode: "connected", host: "127.0.0.1" });
    const rt = createRuntime({ fs, path, http, crypto, home: () => dir, userData: () => dir, settings: store, secrets: { ...secrets, isAvailable: () => false }, onEvent: () => undefined });
    cleanups.push(() => rt.close());
    await expect(rt.setPassword("x")).rejects.toThrow(/cannot encrypt/);
    expect(fs.existsSync(path.join(dir, "connect-key.bin"))).toBe(false);
  });
});
