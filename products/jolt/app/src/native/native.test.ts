// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRIDGE_KEYS, EVENT_CHANNELS, INVOKE_CHANNELS } from "./bridge";
import { createHttpApi } from "../explorer/api";
import { createExplorerStore } from "./explorerStore";
import type { NettingState } from "./agentClient";
import { forwardNetting, registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
import { createSettings, DEFAULT_SETTINGS, FILE_NAME } from "./settings";
import { APP_NAME, devServerUrl, distFile, fakesEnabled, sameOrigin, SCHEME, testHookEnabled } from "./shell";
import { createTray, trayIconFile, WINDOW_ICON_FILE } from "./tray";

describe("shell guards", () => {
  it("is named Jolt and served from jolt://", () => {
    expect(APP_NAME).toBe("Jolt");
    expect(SCHEME).toBe("jolt");
  });

  it("accepts only plain http on this machine as the dev URL", () => {
    expect(devServerUrl("http://localhost:1420")).toBe("http://localhost:1420/");
    expect(devServerUrl("http://127.0.0.1:5173/")).toBe("http://127.0.0.1:5173/");
    for (const bad of [undefined, "", "https://localhost:1420", "http://example.com", "http://u:p@localhost:1", "nonsense"]) expect(devServerUrl(bad)).toBeUndefined();
  });

  it("compares scheme, host and port", () => {
    expect(sameOrigin("jolt://app/x", "jolt://app/")).toBe(true);
    expect(sameOrigin("jolt://other/", "jolt://app/")).toBe(false);
    expect(sameOrigin("file:///a", "file:///b")).toBe(false);
    expect(sameOrigin("http://localhost:1420/a", "http://localhost:1421/")).toBe(false);
  });

  it("maps jolt://app/ requests into dist only", () => {
    const dist = path.posix.join("/x", "dist");
    expect(distFile(path.posix, dist, "jolt://app/")).toBe("/x/dist/index.html");
    expect(distFile(path.posix, dist, "jolt://app/assets/a.js")).toBe("/x/dist/assets/a.js");
    // A dot segment is resolved by the URL parser (it stays inside dist); an encoded slash that would climb out is refused.
    expect(distFile(path.posix, dist, "jolt://app/%2e%2e/secret")).toBe("/x/dist/secret");
    expect(distFile(path.posix, dist, "jolt://app/%2F..%2F..%2Fsecret")).toBeNull();
    expect(distFile(path.posix, dist, "jolt://other/index.html")).toBeNull();
    expect(distFile(path.posix, dist, "collide://app/index.html")).toBeNull();
  });

  it("has the main-process test hook only unpackaged with JOLT_E2E=1", () => {
    expect(testHookEnabled(false, { JOLT_E2E: "1" })).toBe(true);
    expect(testHookEnabled(true, { JOLT_E2E: "1" })).toBe(false);
    expect(testHookEnabled(false, {})).toBe(false);
    expect(testHookEnabled(false, { JOLT_E2E: "true" })).toBe(false);
  });

  it("starts the in-process fakes only unpackaged with JOLT_FAKES=1, and never ships them", () => {
    expect(fakesEnabled(false, { JOLT_FAKES: "1" })).toBe(true);
    expect(fakesEnabled(true, { JOLT_FAKES: "1" })).toBe(false);
    expect(fakesEnabled(false, {})).toBe(false);
    expect(fakesEnabled(false, { JOLT_FAKES: "yes" })).toBe(false);
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { build: { files: string[] } };
    expect(pkg.build.files).toContain("!dist-electron/fakes.cjs");
    const main = readFileSync(new URL("../../electron/main.cjs", import.meta.url), "utf8");
    expect(main).toMatch(/native\.fakesEnabled\(app\.isPackaged, process\.env\)/);
  });
});

/** A folder in memory. */
function memoryFs() {
  const files = new Map<string, string>();
  return {
    files,
    existsSync: (p: string) => files.has(p),
    readFileSync: (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw new Error("ENOENT");
      return v;
    },
    writeFileSync: (p: string, data: string) => void files.set(p, data),
    mkdirSync: () => undefined,
  };
}

describe("settings.json", () => {
  const file = path.posix.join("/ud", FILE_NAME);
  it("writes the defaults when missing and reads a corrupt file as the defaults", () => {
    const fs = memoryFs();
    const s = createSettings({ fs, path: path.posix, userData: () => "/ud" });
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    expect(JSON.parse(fs.files.get(file)!)).toEqual(DEFAULT_SETTINGS);
    fs.files.set(file, "{oops");
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    expect(fs.files.get(file)).toBe("{oops");
  });

  it("checks what the page saves and drops unknown fields", () => {
    const fs = memoryFs();
    const s = createSettings({ fs, path: path.posix, userData: () => "/ud" });
    expect(s.save({ token: "not kept" })).toEqual(DEFAULT_SETTINGS);
    expect(fs.files.get(file)).not.toContain("not kept");
    expect(() => s.save(null)).toThrow(/could not save/);
    expect(() => s.save([1])).toThrow(/could not save/);
  });

  it("says how to fix a folder that cannot be written", () => {
    const fs = { ...memoryFs(), writeFileSync: () => { throw new Error("EACCES"); } };
    const s = createSettings({ fs, path: path.posix, userData: () => "/ud" });
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    expect(() => s.save({})).toThrow(/Jolt could not write settings.json \(EACCES\)/);
  });
});

describe("IPC table", () => {
  type Handler = (event: IpcEventLike, ...args: unknown[]) => unknown;
  const setup = () => {
    const handlers = new Map<string, Handler>();
    const fs = memoryFs();
    const registered = registerBridge({
      ipcMain: { handle: (c, h) => void handlers.set(c, h) },
      isTrusted: (url) => url.startsWith("jolt://app/"),
      settings: createSettings({ fs, path: path.posix, userData: () => "/ud" }),
      netting: { status: () => ({ state: "connected", coreReachable: true }) },
      shared: createHttpApi(async () => ({ ok: true, status: 200, json: async () => ({ path: "/", items: [] }), arrayBuffer: async () => new ArrayBuffer(0) }), "http://127.0.0.1:1"),
      explorer: createExplorerStore({ fs, path: path.posix, userData: () => "/ud" }),
      files: { upload: async () => ({ uploaded: [], failed: [] }), pick: async () => [], save: async () => false },
      conflict: { answer: async () => undefined },
      clipboard: { list: async () => [], content: async () => ({ text: "" }), write: async () => undefined, delete: async () => undefined, clear: async () => undefined },
    });
    return { handlers, registered };
  };

  it("registers every channel of bridge.ts", () => {
    const { registered } = setup();
    expect(registered.sort()).toEqual(Object.values(INVOKE_CHANNELS).sort());
  });

  it("answers Jolt's pages and refuses any other sender", async () => {
    const { handlers } = setup();
    const get = handlers.get(INVOKE_CHANNELS["settings.get"])!;
    expect(await get({ senderFrame: { url: "jolt://app/" } })).toEqual({ ok: true, value: DEFAULT_SETTINGS });
    expect(await get({ senderFrame: { url: "https://example.com/" } })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await get({})).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    const save = handlers.get(INVOKE_CHANNELS["settings.save"])!;
    expect(await save({ senderFrame: { url: "jolt://app/" } }, "bad")).toMatchObject({ ok: false, error: expect.stringMatching(/could not save/) });
    const netting = handlers.get(INVOKE_CHANNELS["netting.status"])!;
    expect(await netting({ senderFrame: { url: "jolt://app/" } })).toEqual({ ok: true, value: { state: "connected", coreReachable: true } });
    expect(await netting({ senderFrame: { url: "https://example.com/" } })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
  });

  it("forwards Netting changes to the window only while it shows Jolt's own page", () => {
    let cb: ((s: NettingState) => void) | null = null;
    const sent: unknown[][] = [];
    let url = "jolt://app/";
    let wc: { isDestroyed(): boolean; getURL(): string; send(...a: unknown[]): void } | null = {
      isDestroyed: () => false,
      getURL: () => url,
      send: (...a) => void sent.push(a),
    };
    const off = forwardNetting({ onStatus: (fn) => ((cb = fn), () => (cb = null)) }, () => wc, (u) => u.startsWith("jolt://app/"));
    cb!({ state: "unreachable", coreReachable: false });
    expect(sent).toEqual([[EVENT_CHANNELS["netting.status"], { state: "unreachable", coreReachable: false }]]);
    url = "https://example.com/";
    cb!({ state: "connected", coreReachable: true });
    wc = null;
    cb!({ state: "connected", coreReachable: true });
    expect(sent).toHaveLength(1);
    off();
    expect(cb).toBeNull();
  });
});

describe("tray", () => {
  it("uses the flame icon, the tooltip Jolt and an Open/Quit menu", () => {
    const calls: string[] = [];
    let menu: { label: string; click: () => void }[] = [];
    const created = createTray({
      createTray: (icon) => {
        calls.push(`icon:${icon}`);
        return { setToolTip: (t: string) => calls.push(`tip:${t}`), setContextMenu: () => undefined, on: () => undefined };
      },
      buildMenu: (t) => (menu = t),
      iconsDir: "/app/electron/icons",
      path: path.posix,
      platform: "linux",
      showWindow: () => calls.push("show"),
      quit: () => calls.push("quit"),
    });
    expect(created.toolTip).toBe("Jolt");
    expect(created.icon).toBe("/app/electron/icons/icon.png");
    expect(calls).toEqual(["icon:/app/electron/icons/icon.png", "tip:Jolt"]);
    expect(menu.map((m) => m.label)).toEqual(["Open Jolt", "Quit Jolt"]);
    expect(trayIconFile("win32")).toBe("icon.ico");
    expect(WINDOW_ICON_FILE).toBe("icon.png");
  });
});

describe("preload", () => {
  const preload = readFileSync(new URL("../../electron/preload.cjs", import.meta.url), "utf8");
  it("exposes window.jolt only, with the channels of bridge.ts", () => {
    expect(preload).toContain('exposeInMainWorld("jolt"');
    expect(preload.match(/exposeInMainWorld\(/g)).toHaveLength(1);
    expect(preload).not.toMatch(/collide/i);
    const channels = [...Object.values(INVOKE_CHANNELS), ...Object.values(EVENT_CHANNELS)];
    for (const channel of channels) expect(preload).toContain(`"${channel}"`);
    expect([...new Set([...preload.matchAll(/"(jolt:[a-z-]+)"/g)].map((m) => m[1]))].sort()).toEqual(channels.sort());
    expect(BRIDGE_KEYS).toEqual(["agent", "clipboard", "conflict", "explorer", "files", "hostApps", "keyfile", "local", "netting", "pins", "settings", "shared"]);
    // R2-3: no picker window for any mode, so no window.jolt.picker and no jolt:picker-call
    expect(INVOKE_CHANNELS).not.toHaveProperty("picker.call");
    expect(preload).not.toContain("jolt:picker-call");
    for (const key of BRIDGE_KEYS) expect(preload).toMatch(new RegExp(`^  ${key}: \\{`, "m"));
  });
});
