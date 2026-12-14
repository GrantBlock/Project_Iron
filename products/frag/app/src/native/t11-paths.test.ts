// T11 (Hrongar): the settings.paths channel (frag:settings-paths) of the IPC table.
import { describe, expect, it } from "vitest";
import { INVOKE_CHANNELS } from "./bridge";
import { NO_PATHS, registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "./ipc";
import { DEFAULT_SETTINGS } from "./settings";

function setup(paths?: () => { saveLocation: string; capturesDir: string }) {
  const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
  registerBridge({
    ipcMain: { handle: (channel, listener) => void handlers.set(channel, listener) },
    isTrusted: (url) => url.startsWith("frag://app/"),
    settings: { get: () => ({ ...DEFAULT_SETTINGS }), save: () => ({ ...DEFAULT_SETTINGS }) },
    ...(paths ? { paths } : {}),
    engine: { status: async () => ({ route: "off" as const, detail: "" }), ask: async () => ({ answer: "", seen: [], assumed: [] }) },
    threads: { save: () => ({}) as never, list: () => [] },
    snap: async () => ({ path: "p.png", dataUrl: "data:,", width: 1, height: 1, takenAt: "t", minimized: false }),
  });
  return (url: string) => handlers.get(INVOKE_CHANNELS["settings.paths"])!({ senderFrame: { url } });
}

describe("settings.paths", () => {
  it("is frag:settings-paths and answers the app's own page with both folders", async () => {
    expect(INVOKE_CHANNELS["settings.paths"]).toBe("frag:settings-paths");
    const call = setup(() => ({ saveLocation: "/u/Frag", capturesDir: "/u/Frag/Local/captures" }));
    expect(await call("frag://app/index.html")).toEqual({ ok: true, value: { saveLocation: "/u/Frag", capturesDir: "/u/Frag/Local/captures" } });
  });

  it("refuses another page, and says so plainly when the main process passed no paths", async () => {
    const call = setup(() => ({ saveLocation: "/u", capturesDir: "/u/c" }));
    expect(await call("https://example.com/")).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    expect(await setup()("frag://app/index.html")).toEqual({ ok: false, error: NO_PATHS });
  });
});
