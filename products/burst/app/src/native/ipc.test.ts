// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CHANNELS, contentSecurityPolicy, nettingOrigin, registerIpc, type IpcMainLike } from "./ipc";

type Handler = Parameters<IpcMainLike["handle"]>[1];

function fakeIpc() {
  const handlers = new Map<string, Handler>();
  const ipcMain: IpcMainLike = { handle: (c, fn) => void handlers.set(c, fn), removeHandler: (c) => void handlers.delete(c) };
  return { ipcMain, handlers };
}

describe("registerIpc", () => {
  it("answers burst:info to the app's own page only, and closeAll removes the handler", () => {
    const { ipcMain, handlers } = fakeIpc();
    const ipc = registerIpc({ ipcMain, version: "0.1.0", isAppUrl: (u) => !!u && u.startsWith("burst://app/") });
    const info = handlers.get(CHANNELS.info)!;
    expect(info({ senderFrame: { url: "burst://app/" } })).toEqual({ ok: true, value: { name: "Burst", version: "0.1.0" } });
    expect(info({ senderFrame: { url: "https://example.invalid/" } })).toEqual({ ok: false, error: "forbidden" });
    ipc.closeAll();
    expect(handlers.size).toBe(0);
  });

  it("burst:config gives the Netting origin and token to the app's page only (B04)", () => {
    const { ipcMain, handlers } = fakeIpc();
    registerIpc({ ipcMain, version: "0.1.0", isAppUrl: (u) => !!u && u.startsWith("burst://app/"), netting: { url: "http://127.0.0.1:4317", token: "test-token" } });
    const config = handlers.get(CHANNELS.config)!;
    expect(config({ senderFrame: { url: "burst://app/" } })).toEqual({ ok: true, value: { nettingUrl: "http://127.0.0.1:4317", token: "test-token", thisDeviceId: null } });
    expect(config({ senderFrame: { url: "https://example.invalid/" } })).toEqual({ ok: false, error: "forbidden" });
  });

  it("the Netting origin is loopback http in dev only, and the CSP allows only self plus it", () => {
    expect(nettingOrigin(undefined, false)).toBe("http://127.0.0.1:4317");
    expect(nettingOrigin("http://localhost:5000/api/", false)).toBe("http://localhost:5000");
    expect(nettingOrigin("https://example.invalid", false)).toBeNull();
    expect(nettingOrigin("http://10.0.0.2:4317", false)).toBeNull();
    expect(nettingOrigin("http://127.0.0.1:4317", true)).toBeNull();
    expect(contentSecurityPolicy("http://127.0.0.1:4317")).toContain("connect-src 'self' http://127.0.0.1:4317 ws://127.0.0.1:4317;");
    expect(contentSecurityPolicy(null)).toContain("connect-src 'self';");
    expect(contentSecurityPolicy(null)).toContain("default-src 'self'");
  });
});
