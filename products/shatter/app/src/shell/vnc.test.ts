// T8 review round 1 (Coder): the desktop VNC link asks main for the helper's password only when noVNC needs it and
// keeps no copy; bytes that arrive before noVNC listens are kept in order.
import { describe, expect, it, vi } from "vitest";
import type { ShatterBridge } from "../native/bridge";
import type { Shortcut } from "../native/shortcut";
import { desktopVnc, IpcChannel } from "./vnc";

function fakeApi() {
  let data: ((id: string, d: Uint8Array) => void) | null = null;
  const api = {
    open: vi.fn(async () => ({ id: "v1", target: "127.0.0.1:5900", helper: true })),
    send: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    password: vi.fn(async () => "pw-secret-123456"),
    onData: (l: (id: string, d: Uint8Array) => void) => ((data = l), () => (data = null)),
    onClosed: () => () => undefined,
  } as unknown as ShatterBridge["vnc"] & { password: ReturnType<typeof vi.fn> };
  return { api, push: (id: string, d: Uint8Array) => data?.(id, d) };
}
const sc = { id: "s1", label: "PC", type: "vnc", target: "127.0.0.1:5900", opensIn: "vnc-embedded" } as Shortcut;

describe("desktop VNC link", () => {
  it("fetches the password only when asked, and holds no copy", async () => {
    const { api } = fakeApi();
    const link = await desktopVnc(api).connect("sess", sc, "127.0.0.1:5900", 5900, { ultravncSettings: "C:\\u.ini" });
    expect(api.open).toHaveBeenCalledWith("sess", "s1", 5900, { ultravncSettings: "C:\\u.ini" });
    expect(api.password).not.toHaveBeenCalled();
    expect(await link.password()).toBe("pw-secret-123456");
    expect(JSON.stringify(link)).not.toContain("pw-secret");
    expect(JSON.stringify(link.channel)).not.toContain("pw-secret");
  });

  it("bytes before onmessage wait in order", async () => {
    const { api, push } = fakeApi();
    const link = await desktopVnc(api).connect("sess", sc, "127.0.0.1:5900", 5900);
    push("v1", new Uint8Array([1]));
    push("v1", new Uint8Array([2]));
    const got: number[] = [];
    const ch = link.channel as IpcChannel;
    ch.onmessage = (e) => got.push(...new Uint8Array(e.data));
    await expect.poll(() => got).toEqual([1, 2]);
  });
});
