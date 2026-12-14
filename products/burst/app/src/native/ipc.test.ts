// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CHANNELS, registerIpc, type IpcMainLike } from "./ipc";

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
});
