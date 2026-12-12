// T8 (Coder): Settings → Remote viewing (VNC ports, Control rule) beside the other fields of shatter.settings.
import { describe, expect, it } from "vitest";
import { loadRemotePrefs, readRemotePrefs, savePref, saveRemotePrefs } from "./prefs";
import { defaultVncPort, formatVncTarget, hasPort, portlessPortOk } from "../native/vnc/target";

const fake = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("remote viewing prefs", () => {
  it("empty until set; saved beside the settings and kept when the settings are saved again", () => {
    const s = fake();
    expect(loadRemotePrefs(s)).toEqual({ vncPorts: [], controlRule: "", ultravncSettings: "" });
    saveRemotePrefs({ vncPorts: [5901, 5902], controlRule: "  Ask first ", ultravncSettings: " C:\\vnc\\ultravnc.ini " }, s);
    expect(loadRemotePrefs(s)).toEqual({ vncPorts: [5901, 5902], controlRule: "Ask first", ultravncSettings: "C:\\vnc\\ultravnc.ini" });
    savePref("settings", { mode: "host", port: 3600, host: "", saveLocation: "" }, s);
    expect(JSON.parse(s.m.get("shatter.settings")!)).toMatchObject({ port: 3600, vncPorts: [5901, 5902], controlRule: "Ask first" });
  });

  it("a stored value that is not a port list is read as not set", () => {
    expect(readRemotePrefs({ vncPorts: ["5900", 0, 70000, 5901.5, 5903, 5903], controlRule: 7 })).toEqual({ vncPorts: [5903], controlRule: "", ultravncSettings: "" });
    expect(readRemotePrefs(null)).toEqual({ vncPorts: [], controlRule: "", ultravncSettings: "" });
  });

  it("the default port, target text and the portless rule", () => {
    expect(defaultVncPort([])).toBe(5900);
    expect(defaultVncPort([5907, 5908])).toBe(5907);
    expect(formatVncTarget({ host: "fd7a::1", port: 5900 })).toBe("[fd7a::1]:5900");
    expect(hasPort("pc-2")).toBe(false);
    expect(hasPort("pc-2:5901")).toBe(true);
    expect(hasPort("[fd7a::1]")).toBe(false);
    expect(portlessPortOk(5999)).toBe(true);
    expect(portlessPortOk(22)).toBe(false);
  });
});
