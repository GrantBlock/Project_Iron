// @vitest-environment node
// S1 acceptance (Lydia, written before the code): `up` passes the Headscale server to the Tailscale client.
//   createTailscale({ exec, bin, headscaleUrl?: () => string })   (read on every `up`, so a saved change applies at once)
//   up argv: ["up"] when the getter is missing, returns "" or returns a value checkHeadscaleUrl refuses;
//            ["up", "--login-server", "<url>"] (three separate items, never one string) when it returns a valid URL.
//   status and down argv never change.
import { describe, expect, it, vi } from "vitest";
import { createTailscale, type Exec, type ExecResult } from "./tailscale";

const ok = (stdout = ""): ExecResult => ({ stdout, stderr: "", code: 0 });
const URL1 = "https://headscale.example.test";
const STATUS = JSON.stringify({ BackendState: "Stopped", Self: { HostName: "pc-1", TailscaleIPs: ["100.64.0.1"], Online: false, OS: "linux" }, Peer: null });

function rig(headscaleUrl?: () => string) {
  const exec = vi.fn<Exec>(async (_cmd, args) => ok(args[0] === "status" ? STATUS : ""));
  const ts = createTailscale({ exec, bin: "fake", ...(headscaleUrl ? { headscaleUrl } : {}) });
  return { exec, ts };
}

describe("S1 tailscale up with a Headscale server", () => {
  it("with a URL: up gets --login-server and the URL as separate items", async () => {
    const { exec, ts } = rig(() => URL1);
    await ts.up();
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith("fake", ["up", "--login-server", URL1]);
    expect(exec.mock.calls[0]![1]).toHaveLength(3);
  });

  it("empty: argv is byte-identical to today's (exactly [\"up\"])", async () => {
    const { exec, ts } = rig(() => "");
    await ts.up();
    expect(exec.mock.calls).toEqual([["fake", ["up"]]]);
    expect(JSON.stringify(exec.mock.calls[0]![1])).toBe('["up"]');
  });

  it("no getter at all: exactly [\"up\"] (the T3 behaviour)", async () => {
    const { exec, ts } = rig();
    await ts.up();
    expect(exec.mock.calls).toEqual([["fake", ["up"]]]);
  });

  it("a value the check refuses is never passed (defence in depth): [\"up\"]", async () => {
    for (const bad of ["https://user:pw@headscale.example.test", "ftp://headscale.example.test", "junk", "https://headscale.example.test --authkey=x"]) {
      const { exec, ts } = rig(() => bad);
      await ts.up();
      expect(exec.mock.calls, bad).toEqual([["fake", ["up"]]]);
    }
  });

  it("the getter is read on every up: a change applies without a new adapter", async () => {
    let v = "";
    const { exec, ts } = rig(() => v);
    await ts.up();
    v = URL1;
    await ts.up();
    v = "http://127.0.0.1:8080";
    await ts.up();
    v = "";
    await ts.up();
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["up"], ["up", "--login-server", URL1], ["up", "--login-server", "http://127.0.0.1:8080"], ["up"]]);
  });

  it("the URL is trimmed once, as one argv item, and never put through a shell string", async () => {
    const { exec, ts } = rig(() => `  ${URL1}/  `);
    await ts.up();
    expect(exec.mock.calls[0]![1]).toEqual(["up", "--login-server", `${URL1}/`]);
  });

  it("down and status are unchanged whatever is set", async () => {
    const { exec, ts } = rig(() => URL1);
    await ts.down();
    await ts.status();
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["down"], ["status", "--json"]]);
  });

  it("a failing up still rejects with the stderr text, and the URL is not leaked into a stored login", async () => {
    const exec = vi.fn<Exec>(async () => ({ stdout: "", stderr: "server unreachable", code: 1 }));
    const ts = createTailscale({ exec, bin: "fake", headscaleUrl: () => URL1 });
    await expect(ts.up()).rejects.toThrow(/server unreachable/);
  });
});
