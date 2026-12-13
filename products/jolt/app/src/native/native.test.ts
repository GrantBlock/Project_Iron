// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRIDGE_KEYS, INVOKE_CHANNELS } from "./bridge";
import { registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
import { createSettings, FILE_NAME } from "./settings";
import { APP_NAME, devServerUrl, distFile, sameOrigin, SCHEME, testHookEnabled } from "./shell";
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
    expect(s.get()).toEqual({});
    expect(fs.files.get(file)).toBe("{}\n");
    fs.files.set(file, "{oops");
    expect(s.get()).toEqual({});
    expect(fs.files.get(file)).toBe("{oops");
  });

  it("checks what the page saves and drops unknown fields", () => {
    const fs = memoryFs();
    const s = createSettings({ fs, path: path.posix, userData: () => "/ud" });
    expect(s.save({ token: "not kept" })).toEqual({});
    expect(fs.files.get(file)).toBe("{}\n");
    expect(() => s.save(null)).toThrow(/could not save/);
    expect(() => s.save([1])).toThrow(/could not save/);
  });

  it("says how to fix a folder that cannot be written", () => {
    const fs = { ...memoryFs(), writeFileSync: () => { throw new Error("EACCES"); } };
    const s = createSettings({ fs, path: path.posix, userData: () => "/ud" });
    expect(s.get()).toEqual({});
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
    expect(await get({ senderFrame: { url: "jolt://app/" } })).toEqual({ ok: true, value: {} });
    expect(await get({ senderFrame: { url: "https://example.com/" } })).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await get({})).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    const save = handlers.get(INVOKE_CHANNELS["settings.save"])!;
    expect(await save({ senderFrame: { url: "jolt://app/" } }, "bad")).toMatchObject({ ok: false, error: expect.stringMatching(/could not save/) });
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
    for (const channel of Object.values(INVOKE_CHANNELS)) expect(preload).toContain(`"${channel}"`);
    expect([...preload.matchAll(/"(jolt:[a-z-]+)"/g)].map((m) => m[1]).sort()).toEqual(Object.values(INVOKE_CHANNELS).sort());
    expect(BRIDGE_KEYS).toEqual(["settings"]);
  });
});
