// @vitest-environment node
// T3 review nits (Hrongar): no overlapping polls and a 5 s status timeout; SHATTER_TAILSCALE_BIN only when the app
// is not packaged.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTailscale, STATUS_TIMEOUT_MS, tailscaleBin, type Exec, type TailscaleReading } from "./adapters/tailscale";
import { createVpnService } from "./vpn";
import { createVpnWatcher, POLL_MS } from "./vpnWatcher";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const OFF: TailscaleReading = { state: "off", backend: "Stopped", self: null, nodes: [] };
const ON: TailscaleReading = { state: "connected", backend: "Running", self: null, nodes: [] };

describe("watcher: no overlapping polls", () => {
  it("a tick while a status call is still running is skipped; a late answer never overwrites a newer one", async () => {
    let calls = 0;
    let inFlight = 0;
    let most = 0;
    const answers: ((r: TailscaleReading) => void)[] = [];
    const adapter = {
      status: () =>
        new Promise<TailscaleReading>((resolve) => {
          calls++;
          most = Math.max(most, ++inFlight);
          answers.push((r) => {
            inFlight--;
            resolve(r);
          });
        }),
      up: async () => undefined,
      down: async () => undefined,
    };
    const w = createVpnWatcher({ adapter, onChange: () => undefined });
    w.start();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3); // the first call hangs for 3 ticks
    expect(calls).toBe(1);
    answers[0](ON);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.current().state).toBe("connected");
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(calls).toBe(2);
    expect(most).toBe(1);
    answers[1](OFF);
    await vi.advanceTimersByTimeAsync(0);
    expect(w.current().state).toBe("dropped");
    w.stop();
  });

  it("Connect waits out a poll that began before it, then polls at once", async () => {
    let reading: TailscaleReading = OFF;
    let release: (() => void) | null = null;
    let calls = 0;
    const adapter = {
      status: () => {
        calls++;
        const r = reading;
        return calls === 1 ? new Promise<TailscaleReading>((res) => (release = () => res(r))) : Promise.resolve(r);
      },
      up: async () => {
        reading = ON;
      },
      down: async () => undefined,
    };
    const w = createVpnWatcher({ adapter, onChange: () => undefined });
    w.start();
    const p = w.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.current().state).toBe("connecting");
    release!();
    await p;
    expect(calls).toBe(2);
    expect(w.current().state).toBe("connected");
    w.stop();
  });
});

describe("adapter: status timeout", () => {
  it("a status call that does not answer within 5 s rejects, and the watcher reports a drop", async () => {
    expect(STATUS_TIMEOUT_MS).toBe(5000);
    let hang = false;
    const exec: Exec = (_c, args) =>
      hang && args[0] === "status" ? new Promise(() => undefined) : Promise.resolve({ stdout: JSON.stringify({ BackendState: "Running", Self: null, Peer: null }), stderr: "", code: 0 });
    const ts = createTailscale({ exec });
    hang = true;
    const r = ts.status();
    const check = expect(r).rejects.toThrow(/within 5 s/);
    await vi.advanceTimersByTimeAsync(5000);
    await check;

    hang = false;
    const w = createVpnWatcher({ adapter: ts, onChange: () => undefined });
    w.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.current().state).toBe("connected");
    hang = true;
    await vi.advanceTimersByTimeAsync(POLL_MS + STATUS_TIMEOUT_MS);
    expect(w.current().state).toBe("dropped");
    w.stop();
  });
});

describe("SHATTER_TAILSCALE_BIN only when not packaged", () => {
  it("tailscaleBin ignores the override in a packaged app", () => {
    expect(tailscaleBin({ SHATTER_TAILSCALE_BIN: "/opt/fake/tailscale" }, false)).toBe("/opt/fake/tailscale");
    expect(tailscaleBin({ SHATTER_TAILSCALE_BIN: "/opt/fake/tailscale" }, true)).toBe("tailscale");
  });

  it("the VPN service runs the override only when told the app is not packaged (default: packaged)", async () => {
    const run = async (packaged?: boolean) => {
      const cmds: string[] = [];
      const exec: Exec = async (cmd) => (cmds.push(cmd), { stdout: JSON.stringify({ BackendState: "Stopped", Self: null, Peer: null }), stderr: "", code: 0 });
      const files: Record<string, string> = {};
      const svc = createVpnService({
        exec,
        env: { SHATTER_TAILSCALE_BIN: "/opt/fake/tailscale" },
        packaged,
        onChange: () => undefined,
        hostConfig: { fs: { existsSync: (p) => p in files, readFileSync: (p) => files[p], writeFileSync: (p, d) => void (files[p] = d), mkdirSync: () => undefined }, path: { join: (...p) => p.join("/") }, userData: () => "/u" },
        applyBind: async () => undefined,
      });
      svc.start();
      await vi.advanceTimersByTimeAsync(0);
      svc.stop();
      return cmds[0];
    };
    expect(await run(false)).toBe("/opt/fake/tailscale");
    expect(await run(true)).toBe("tailscale");
    expect(await run(undefined)).toBe("tailscale");
  });
});
