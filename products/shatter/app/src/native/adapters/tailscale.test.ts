// @vitest-environment node
// T3 acceptance (Lydia, written before the code): the Tailscale CLI adapter, with an injected exec (no real CLI).
//
// What `src/native/adapters/tailscale.ts` must export (Hrongar builds this; zod is Collide's dependency, allowed):
//
//   export type ExecResult = { stdout: string; stderr: string; code: number };
//   /** Runs a program (no shell). Resolves with its output and exit code; rejects with an error whose `code` is
//    *  "ENOENT" when the program is not found. */
//   export type Exec = (cmd: string, args: string[]) => Promise<ExecResult>;
//
//   export type Backend = string;                      // Tailscale's BackendState: "Running", "Stopped", "NeedsLogin", "Starting", …
//   export interface VpnNode { name: string; address: string; online: boolean; os: string; self: boolean }
//   export interface ParsedStatus { backend: Backend; self: VpnNode | null; nodes: VpnNode[] }
//   /** Parses `tailscale status --json` (zod; unknown fields ignored). Throws on bad JSON or a missing BackendState.
//    *  nodes = Self first (self: true), then every Peer sorted by name. name = HostName, address = TailscaleIPs[0]
//    *  ("" when none), online = Online, os = OS. Peer null → no peers. Never keeps the login (User, AuthURL). */
//   export function parseStatus(json: string): ParsedStatus;
//
//   export type AdapterState = "connected" | "connecting" | "off" | "not-installed";
//   export interface TailscaleReading { state: AdapterState; backend: Backend | null; self: VpnNode | null; nodes: VpnNode[]; message?: string }
//   /** The CLI: env SHATTER_TAILSCALE_BIN (A) when set and non-empty, else "tailscale" (on PATH). */
//   export function tailscaleBin(env: Record<string, string | undefined>): string;
//   export function createTailscale(deps: { exec: Exec; bin?: string }): {
//     /** exec(bin, ["status", "--json"]); parses stdout when it is JSON whatever the exit code.
//      *  Running → "connected"; Starting → "connecting"; Stopped → "off"; NeedsLogin → "off" with a message that
//      *  says to log in to Tailscale; ENOENT → "not-installed" (backend null, no nodes) with a fix message that includes
//      *  "Install Tailscale". Any other failure (exec rejects, non-JSON stdout) → the promise rejects. */
//     status(): Promise<TailscaleReading>;
//     /** exec(bin, ["up"]) exactly (no auth key, nothing stored); rejects (message includes stderr) on a non-zero
//      *  exit; rejects with the not-installed fix message on ENOENT. */
//     up(): Promise<void>;
//     /** exec(bin, ["down"]) exactly; same failures as up. */
//     down(): Promise<void>;
//   };
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { createTailscale, parseStatus, tailscaleBin, type Exec, type ExecResult } from "./tailscale";

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../tests/fixtures/tailscale/${name}`, import.meta.url)), "utf8");
const CONNECTED = fixture("status-connected.json");
const STOPPED = fixture("status-stopped.json");
const NEEDS_LOGIN = fixture("status-needs-login.json");

const ok = (stdout: string, code = 0): ExecResult => ({ stdout, stderr: "", code });
const enoent = () => Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT", errno: -2, syscall: "spawn tailscale" });

describe("parseStatus (recorded status --json samples)", () => {
  it("connected: BackendState Running, Self first then peers by name, IPv4 address, online marks, OS", () => {
    const s = parseStatus(CONNECTED);
    expect(s.backend).toBe("Running");
    expect(s.self).toEqual({ name: "pc-1", address: "100.64.0.1", online: true, os: "windows", self: true });
    expect(s.nodes).toEqual([
      { name: "pc-1", address: "100.64.0.1", online: true, os: "windows", self: true },
      { name: "pc-2", address: "100.64.0.2", online: true, os: "linux", self: false },
      { name: "pc-3", address: "100.64.0.3", online: false, os: "windows", self: false },
    ]);
  });

  it("stopped: BackendState Stopped, Peer null → only Self, offline", () => {
    const s = parseStatus(STOPPED);
    expect(s.backend).toBe("Stopped");
    expect(s.nodes).toEqual([{ name: "pc-1", address: "100.64.0.1", online: false, os: "windows", self: true }]);
  });

  it("needs login: BackendState NeedsLogin, Self with no addresses → address ''", () => {
    const s = parseStatus(NEEDS_LOGIN);
    expect(s.backend).toBe("NeedsLogin");
    expect(s.self).toEqual({ name: "pc-1", address: "", online: false, os: "windows", self: true });
    expect(s.nodes.filter((n) => !n.self)).toEqual([]);
  });

  it("keeps nothing of the login (User, LoginName, AuthURL) in what it returns", () => {
    const text = JSON.stringify(parseStatus(CONNECTED));
    expect(text).not.toMatch(/LoginName|example\.invalid|AuthURL|nodekey:/);
  });

  it("throws on bad JSON and on a missing or non-string BackendState", () => {
    expect(() => parseStatus("not json")).toThrow();
    expect(() => parseStatus("{}")).toThrow();
    expect(() => parseStatus(JSON.stringify({ BackendState: 3, Self: null, Peer: null }))).toThrow();
  });
});

describe("tailscaleBin", () => {
  it("SHATTER_TAILSCALE_BIN when set, else tailscale on PATH", () => {
    expect(tailscaleBin({ SHATTER_TAILSCALE_BIN: "/opt/fake/tailscale" })).toBe("/opt/fake/tailscale");
    expect(tailscaleBin({})).toBe("tailscale");
    expect(tailscaleBin({ SHATTER_TAILSCALE_BIN: "" })).toBe("tailscale");
  });
});

describe("createTailscale", () => {
  it("status runs `<bin> status --json` and maps Running → connected with the nodes", async () => {
    const exec = vi.fn<Exec>(async () => ok(CONNECTED));
    const r = await createTailscale({ exec, bin: "/x/tailscale" }).status();
    expect(exec).toHaveBeenCalledExactlyOnceWith("/x/tailscale", ["status", "--json"]);
    expect(r.state).toBe("connected");
    expect(r.backend).toBe("Running");
    expect(r.self?.name).toBe("pc-1");
    expect(r.nodes.map((n) => [n.name, n.online])).toEqual([["pc-1", true], ["pc-2", true], ["pc-3", false]]);
  });

  it("uses tailscale on PATH when no bin is given", async () => {
    const exec = vi.fn<Exec>(async () => ok(STOPPED));
    await createTailscale({ exec }).status();
    expect(exec).toHaveBeenCalledWith("tailscale", ["status", "--json"]);
  });

  it("Stopped → off (even when the CLI exits non-zero with JSON on stdout)", async () => {
    const r = await createTailscale({ exec: async () => ok(STOPPED, 1) }).status();
    expect(r.state).toBe("off");
    expect(r.backend).toBe("Stopped");
  });

  it("NeedsLogin → off, with a message to log in to Tailscale", async () => {
    const r = await createTailscale({ exec: async () => ok(NEEDS_LOGIN) }).status();
    expect(r.state).toBe("off");
    expect(r.backend).toBe("NeedsLogin");
    expect(r.message).toMatch(/log ?in/i);
    expect(r.message).toMatch(/tailscale/i);
  });

  it("Starting → connecting", async () => {
    const json = JSON.stringify({ ...JSON.parse(STOPPED), BackendState: "Starting" });
    const r = await createTailscale({ exec: async () => ok(json) }).status();
    expect(r.state).toBe("connecting");
  });

  it("missing CLI (ENOENT) → not-installed with a fix message, no nodes", async () => {
    const r = await createTailscale({ exec: async () => Promise.reject(enoent()) }).status();
    expect(r.state).toBe("not-installed");
    expect(r.backend).toBeNull();
    expect(r.self).toBeNull();
    expect(r.nodes).toEqual([]);
    expect(r.message).toMatch(/install tailscale/i);
  });

  it("any other failure rejects (exec error, non-JSON output)", async () => {
    await expect(createTailscale({ exec: async () => Promise.reject(new Error("boom")) }).status()).rejects.toThrow();
    await expect(createTailscale({ exec: async () => ({ stdout: "", stderr: "failed to connect to local tailscaled", code: 1 }) }).status()).rejects.toThrow();
  });

  it("up runs exactly `<bin> up` and down exactly `<bin> down` (no auth key, nothing stored)", async () => {
    const exec = vi.fn<Exec>(async () => ok(""));
    const ts = createTailscale({ exec, bin: "tailscale" });
    await ts.up();
    await ts.down();
    expect(exec.mock.calls).toEqual([
      ["tailscale", ["up"]],
      ["tailscale", ["down"]],
    ]);
  });

  it("up and down reject on a non-zero exit, with the CLI's stderr in the message", async () => {
    const exec: Exec = async () => ({ stdout: "", stderr: "Access denied: run as administrator", code: 1 });
    const ts = createTailscale({ exec });
    await expect(ts.up()).rejects.toThrow(/Access denied/);
    await expect(ts.down()).rejects.toThrow(/Access denied/);
  });

  it("up and down reject with the install fix message when the CLI is missing", async () => {
    const ts = createTailscale({ exec: async () => Promise.reject(enoent()) });
    await expect(ts.up()).rejects.toThrow(/install tailscale/i);
    await expect(ts.down()).rejects.toThrow(/install tailscale/i);
  });
});
