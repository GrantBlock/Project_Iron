// T3 (Hrongar): the status light, Connect / Disconnect and the Nodes list in jsdom, over a fake desktop bridge;
// the hook's vpn field; the test-only browser fake is chosen only in a dev build with ?fakeVpn=1 and no bridge.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import type { ShatterBridge, VpnSnapshot } from "../native/bridge";
import type { RefStateV1 } from "./refState";
import { hookVpn, wantsFake } from "./vpn";

const hook = () => (window as unknown as { __shatter: { state(): RefStateV1 } }).__shatter;
const n = (name: string, address: string, online: boolean, self = false) => ({ name, address, online, os: "windows", self });
const CONNECTED: VpnSnapshot = { state: "connected", self: n("pc-1", "100.64.0.1", true, true), nodes: [n("pc-1", "100.64.0.1", true, true), n("pc-2", "100.64.0.2", true), n("pc-3", "100.64.0.3", false)] };

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { shatter?: unknown }).shatter;
});

function fakeBridge(initial: VpnSnapshot) {
  let listener: ((s: VpnSnapshot) => void) | null = null;
  const calls: string[] = [];
  const vpn: ShatterBridge["vpn"] = {
    status: async () => initial,
    connect: async () => (calls.push("connect"), CONNECTED),
    disconnect: async () => (calls.push("disconnect"), { state: "off", self: null, nodes: [] }),
    onChange: (l) => {
      listener = l;
      return () => (listener = null);
    },
  };
  const bridge = {
    settings: { get: async () => ({ mode: "host", port: 3600, host: "", saveLocation: "" }), save: async (s: unknown) => s },
    sessions: { list: async () => [], create: async () => null, update: async () => null, remove: async () => undefined, exportZip: async () => null, onEvent: () => () => undefined },
    host: { status: async () => ({ mode: "host", saveLocation: null, server: "off", port: null, hasPassword: false, error: null }), setPassword: async () => null },
    dialog: { chooseFolder: async () => null },
    vpn,
  };
  (window as unknown as { shatter: unknown }).shatter = bridge;
  return { calls, push: (s: VpnSnapshot) => act(() => listener?.(s)) };
}

const light = () => within(screen.getByRole("banner")).getByRole("status", { name: "Mesh VPN" });

describe("T3 mesh VPN in the shell", () => {
  it("without a bridge (plain browser): Off, Connect disabled, hook vpn off", () => {
    render(<App />);
    expect(light().textContent).toBe("Off");
    expect(light().getAttribute("data-state")).toBe("off");
    expect((screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement).disabled).toBe(true);
    expect(hook().state().vpn).toEqual({ state: "off", self: null, nodes: [] });
    expect(screen.getByRole("list", { name: "Nodes" })).toBeTruthy();
  });

  it("desktop: the light, Nodes with online/offline words, Connect and Disconnect, the hook", async () => {
    const b = fakeBridge({ state: "off", self: null, nodes: [] });
    render(<App />);
    const connect = await screen.findByRole("button", { name: "Connect" });
    await waitFor(() => expect((connect as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(connect);
    await waitFor(() => expect(light().textContent).toBe("Connected"));
    expect(b.calls).toEqual(["connect"]);
    const items = within(screen.getByRole("list", { name: "Nodes" })).getAllByRole("listitem");
    expect(items.map((i) => [/pc-\d/.exec(i.textContent ?? "")?.[0], /\boffline\b/.test(i.textContent ?? "") ? "offline" : "online"])).toEqual([
      ["pc-1", "online"],
      ["pc-2", "online"],
      ["pc-3", "offline"],
    ]);
    expect(hook().state().vpn).toEqual(hookVpn(CONNECTED));
    expect(hook().state().vpn.nodes[0]).toEqual({ name: "pc-1", address: "100.64.0.1", online: true });

    b.push({ ...CONNECTED, state: "dropped" });
    expect(light().textContent).toBe("Dropped");
    expect(light().getAttribute("data-state")).toBe("dropped");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(light().textContent).toBe("Off"));
    expect(b.calls).toEqual(["connect", "disconnect"]);
  });

  it("not installed: the fix message is shown", async () => {
    fakeBridge({ state: "not-installed", self: null, nodes: [], message: "Tailscale is not installed on this PC. Install Tailscale, then restart Shatter." });
    render(<App />);
    await waitFor(() => expect(light().textContent).toBe("Not installed"));
    expect(screen.getByText(/Install Tailscale/)).toBeTruthy();
  });

  it("the browser fake is wanted only in a dev build, with ?fakeVpn=1 and no bridge", () => {
    expect(wantsFake("?fakeVpn=1", true, undefined)).toBe(true);
    expect(wantsFake("?fakeVpn=1", false, undefined)).toBe(false);
    expect(wantsFake("?fakeVpn=1", true, {})).toBe(false);
    expect(wantsFake("", true, undefined)).toBe(false);
  });
});
