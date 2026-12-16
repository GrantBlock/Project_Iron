// @vitest-environment node
// S13 acceptance (Lydia): the IPC table of the builds panel. Names only; the channels are fixed; untrusted senders are refused.
import { describe, expect, it, vi } from "vitest";
import { BRIDGE_KEYS, INVOKE_CHANNELS } from "../bridge";
import { registerBridge, UNTRUSTED_SENDER, type IpcEventLike } from "../ipc";
import { DEFAULT_SETTINGS, type SettingsStore } from "../settings";

function setup() {
  const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
  const settings: SettingsStore = { get: () => ({ ...DEFAULT_SETTINGS }), save: () => ({ ...DEFAULT_SETTINGS }) };
  const builds = {
    status: vi.fn(async () => ({ online: true, apps: [] })),
    start: vi.fn(async (name: string) => ({ name, status: "building" })),
    stop: vi.fn(async (name: string) => ({ name, status: "stopped" })),
  };
  registerBridge({
    ipcMain: { handle: (c, l) => void handlers.set(c, l) },
    isTrusted: (url) => url.startsWith("shatter://app/"),
    settings,
    builds,
  } as Parameters<typeof registerBridge>[0]);
  const call = (channel: string, url: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url } }, ...args);
  return { builds, call, handlers };
}

describe("S13 IPC", () => {
  it("has the three channels and the bridge key", () => {
    expect(INVOKE_CHANNELS).toMatchObject({ "builds.status": "shatter:builds-status", "builds.start": "shatter:builds-start", "builds.stop": "shatter:builds-stop" });
    expect(BRIDGE_KEYS).toContain("builds");
  });
  it("status, start and stop answer the app's own page and pass only the name", async () => {
    const { call, builds } = setup();
    expect(await call("shatter:builds-status", "shatter://app/")).toEqual({ ok: true, value: { online: true, apps: [] } });
    expect(await call("shatter:builds-start", "shatter://app/index.html", "hoard")).toEqual({ ok: true, value: { name: "hoard", status: "building" } });
    expect(await call("shatter:builds-stop", "shatter://app/", "hoard")).toEqual({ ok: true, value: { name: "hoard", status: "stopped" } });
    // extra arguments (a URL, a command) never reach the service
    await call("shatter:builds-start", "shatter://app/", "hoard", "http://evil.example", { command: "calc" });
    expect(builds.start.mock.calls[builds.start.mock.calls.length - 1]).toEqual(["hoard"]);
  });
  it("a name that is not a string is refused with ok: false and the service is not called", async () => {
    const { call, builds } = setup();
    for (const bad of [undefined, 7, { name: "hoard" }, ["hoard"], null]) {
      const r = (await call("shatter:builds-start", "shatter://app/", bad)) as { ok: boolean };
      expect(r.ok).toBe(false);
      expect(((await call("shatter:builds-stop", "shatter://app/", bad)) as { ok: boolean }).ok).toBe(false);
    }
    expect(builds.start).not.toHaveBeenCalled();
    expect(builds.stop).not.toHaveBeenCalled();
  });
  it("a service rejection becomes its message", async () => {
    const { call, builds } = setup();
    builds.start.mockRejectedValueOnce(new Error("Unknown app: nope"));
    expect(await call("shatter:builds-start", "shatter://app/", "nope")).toEqual({ ok: false, error: "Unknown app: nope" });
  });
  it("refuses any other sender", async () => {
    const { call, builds } = setup();
    for (const ch of ["shatter:builds-status", "shatter:builds-start", "shatter:builds-stop"]) {
      expect(await call(ch, "https://example.com/", "hoard")).toEqual({ ok: false, error: UNTRUSTED_SENDER });
    }
    expect(builds.status).not.toHaveBeenCalled();
    expect(builds.start).not.toHaveBeenCalled();
  });
});
