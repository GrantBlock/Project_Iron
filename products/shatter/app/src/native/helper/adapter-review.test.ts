// @vitest-environment node
// T8 review round 1 (Coder): UltraVNC ignores --bind, --port and SHATTER_VNC_PASSWORD, so its adapter starts nothing
// without Grant's ultravnc.ini (Settings → Remote viewing → UltraVNC settings file), and never claims a binding.
import { describe, expect, it, vi } from "vitest";
import { createVncServerAdapter, NEEDS_ULTRAVNC_SETTINGS, settingsFileOk, ultravncArgs } from "./adapter";

const child = () => ({ pid: 1, kill: vi.fn(() => true), on: vi.fn() });

describe("UltraVNC adapter", () => {
  it("refuses to start without a settings file, and spawns nothing", async () => {
    const spawn = vi.fn(child);
    const a = createVncServerAdapter({ bin: "winvnc.exe", spawn, args: ultravncArgs, needsSettingsFile: true, ready: async () => true });
    await expect(a.start({ bind: "100.64.0.1", port: 5900, password: "p".repeat(12) })).rejects.toThrow(NEEDS_ULTRAVNC_SETTINGS);
    await expect(a.start({ bind: "100.64.0.1", port: 5900, password: "p".repeat(12), settingsFile: "\\\\server\\share\\u.ini" })).rejects.toThrow(/settings file/);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("with Grant's file: winvnc -settings <file> -run, no bind or port arguments", async () => {
    const spawn = vi.fn(child);
    const a = createVncServerAdapter({ bin: "winvnc.exe", spawn, args: ultravncArgs, needsSettingsFile: true, ready: async () => true });
    await a.start({ bind: "100.64.0.1", port: 5900, password: "p".repeat(12), settingsFile: "C:\\UltraVNC\\ultravnc.ini" });
    expect((spawn.mock.calls[0] as unknown[])[1]).toEqual(["-settings", "C:\\UltraVNC\\ultravnc.ini", "-run"]);
  });

  it("settings file check", () => {
    expect(settingsFileOk("C:\\Program Files\\uvnc bvba\\UltraVNC\\ultravnc.ini")).toBe(true);
    for (const bad of [undefined, "", "ultravnc.ini", "C:\\a\\..\\b.ini", "\\\\srv\\s\\u.ini", "C:\\u.txt", "/etc/u.ini"]) expect(settingsFileOk(bad), String(bad)).toBe(false);
  });
});
