// @vitest-environment node
// T8 acceptance (Lydia, written before the code): the Shatter helper (ticket Build: "on request starts the VNC server,
// stops it on Disconnect; listens only on the mesh address (D18)"; VNC passwords only in Credential Manager).
//
// What the app must provide, module `src/native/helper/index.ts` (main process, adapters injected, no Electron import):
//   createVncHelper(deps: {
//     adapter: VncServerAdapter;            // src/native/helper/adapter.ts type: start({ bind, port, password }): Promise<void>; stop(): Promise<void>
//     credentials: CredentialStore;         // src/native/adapters/credentials.ts: get(target) / set(target, secret) / delete(target)
//     meshAddress(): string | null;         // this PC's address on the mesh (T3 vpn.self.address); null while the VPN is not connected
//   }): VncHelper
//   VncHelper.start({ port }): Promise<{ ok: true; address: string; port: number } | { ok: false; error: string }>   never throws
//   VncHelper.stop(): Promise<void>        idempotent
//   VncHelper.status(): { running: boolean; address: string | null; port: number | null }
//   Rules:
//   - No mesh address (VPN off, dropped, not installed): { ok: false, error } whose text mentions the VPN or the mesh; the
//     adapter is not started (D18: never fall back to 0.0.0.0, ::, or 127.0.0.1 for a viewer on another PC).
//   - The adapter binds exactly the mesh address: start({ bind: <mesh address>, port, password }); `bind` is never "0.0.0.0",
//     "::" or empty.
//   - The password is Windows Credential Manager's: the credential target is exactly "Shatter VNC" (A); an existing secret is
//     reused; none → a random one of at least 12 characters is made and stored with credentials.set. It is handed to the
//     adapter and nowhere else: not in the result, not in status(), not in an error text.
//   - start twice on the same port: the adapter starts once, both answers ok. start on another port while running:
//     { ok: false, error mentioning "already running" }. The adapter rejecting: { ok: false, error } containing its message,
//     and status() is not running (a later start tries again).
//   - stop(): calls adapter.stop() once when running, nothing when not; afterwards status() is not running and start works again.
import { describe, expect, it, vi } from "vitest";
import { createVncHelper } from "./index";

function setup(mesh: string | null = "100.64.0.1", stored: string | null = null) {
  const store = new Map<string, string>();
  if (stored) store.set("Shatter VNC", stored);
  const credentials = {
    get: vi.fn(async (t: string) => store.get(t) ?? null),
    set: vi.fn(async (t: string, s: string) => void store.set(t, s)),
    delete: vi.fn(async (t: string) => void store.delete(t)),
  };
  const adapter = { start: vi.fn(async () => undefined), stop: vi.fn(async () => undefined) };
  let address = mesh;
  const helper = createVncHelper({ adapter, credentials, meshAddress: () => address });
  return { helper, adapter, credentials, store, setMesh: (a: string | null) => (address = a) };
}

describe("Shatter helper", () => {
  it("binds the VNC server to the mesh address only, with a generated password kept in the credential store", async () => {
    const { helper, adapter, credentials, store } = setup();
    const r = await helper.start({ port: 5901 });
    expect(r).toEqual({ ok: true, address: "100.64.0.1", port: 5901 });
    expect(adapter.start).toHaveBeenCalledTimes(1);
    const arg = (adapter.start.mock.calls[0] as unknown as [{ bind: string; port: number; password: string }])[0];
    expect(arg.bind).toBe("100.64.0.1");
    expect(arg.port).toBe(5901);
    expect(arg.password.length).toBeGreaterThanOrEqual(12);
    expect(credentials.set).toHaveBeenCalledWith("Shatter VNC", arg.password);
    expect(store.get("Shatter VNC")).toBe(arg.password);
    expect(JSON.stringify(r)).not.toContain(arg.password);
    expect(JSON.stringify(helper.status())).not.toContain(arg.password);
    expect(helper.status()).toEqual({ running: true, address: "100.64.0.1", port: 5901 });
  });

  it("reuses a stored password and does not write a new one", async () => {
    const { helper, adapter, credentials } = setup("100.64.0.1", "stored-secret-123");
    await helper.start({ port: 5900 });
    expect((adapter.start.mock.calls[0] as unknown as [{ password: string }])[0].password).toBe("stored-secret-123");
    expect(credentials.set).not.toHaveBeenCalled();
  });

  it("refuses to start without a mesh address, and starts nothing", async () => {
    const { helper, adapter } = setup(null);
    const r = await helper.start({ port: 5900 });
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/vpn|mesh/i);
    expect(adapter.start).not.toHaveBeenCalled();
    expect(helper.status()).toEqual({ running: false, address: null, port: null });
  });

  it("start twice on one port starts once; another port while running is refused", async () => {
    const { helper, adapter } = setup();
    expect((await helper.start({ port: 5900 })).ok).toBe(true);
    expect((await helper.start({ port: 5900 })).ok).toBe(true);
    expect(adapter.start).toHaveBeenCalledTimes(1);
    const other = await helper.start({ port: 5901 });
    expect(other.ok).toBe(false);
    expect((other as { error: string }).error).toMatch(/already running/i);
  });

  it("an adapter failure is reported without the password, and a later start tries again", async () => {
    const { helper, adapter } = setup("100.64.0.1", "stored-secret-123");
    adapter.start.mockRejectedValueOnce(new Error("winvnc.exe not found"));
    const r = await helper.start({ port: 5900 });
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("winvnc.exe not found");
    expect((r as { error: string }).error).not.toContain("stored-secret-123");
    expect(helper.status().running).toBe(false);
    expect((await helper.start({ port: 5900 })).ok).toBe(true);
    expect(adapter.start).toHaveBeenCalledTimes(2);
  });

  it("stop() stops the server once, is idempotent, and lets start work again", async () => {
    const { helper, adapter } = setup();
    await helper.stop();
    expect(adapter.stop).not.toHaveBeenCalled();
    await helper.start({ port: 5900 });
    await helper.stop();
    await helper.stop();
    expect(adapter.stop).toHaveBeenCalledTimes(1);
    expect(helper.status()).toEqual({ running: false, address: null, port: null });
    expect((await helper.start({ port: 5900 })).ok).toBe(true);
    expect(adapter.start).toHaveBeenCalledTimes(2);
  });
});
