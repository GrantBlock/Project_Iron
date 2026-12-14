// SPDX-License-Identifier: AGPL-3.0-only
// NT12: the Netting hook script `products/netting/agent/hooks/netting-hook.mjs` (A), tested against a fake Netting Agent HTTP server
// (and, for the round trip, against core). Modelled on Burst's B11 hook (products/burst/hooks, read only).
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { addUser, closeAll, fakeHttp, getRun, pairDevice, postEvent, startSchedEnv } from "./helpers";

afterEach(closeAll);
const HOOK = resolve(dirname(fileURLToPath(import.meta.url)), "../../../agent/hooks/netting-hook.mjs");

function project(optIn: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "nt12-proj-"));
  mkdirSync(join(dir, ".git"));
  if (optIn) writeFileSync(join(dir, ".netting-opt-in"), "");
  return dir;
}
function runHook(payload: unknown, env: Record<string, string>) {
  return new Promise<{ code: number | null; ms: number; stderr: string }>((res) => {
    const t0 = Date.now();
    const p = spawn("node", [HOOK], { cwd: tmpdir(), env: { ...process.env, ...env } });
    let stderr = ""; p.stderr.on("data", (c) => (stderr += c));
    p.on("close", (code) => res({ code, ms: Date.now() - t0, stderr }));
    p.stdin.end(typeof payload === "string" ? payload : JSON.stringify(payload));
  });
}
const start = (sid: string, cwd: string) => ({ hook_event_name: "SessionStart", session_id: sid, cwd, source: "startup" });
const stop = (sid: string, cwd: string, extra: object = {}) => ({ hook_event_name: "Stop", session_id: sid, cwd, ...extra });
const agent = () => fakeHttp(() => ({ status: 200, body: JSON.stringify({ applied: true }) }));
const bodies = (a: Awaited<ReturnType<typeof agent>>) => a.seen.map((r) => JSON.parse(r.body));

describe("netting-hook.mjs", () => {
  it("SessionStart posts one `started` run-event to <agent>/api/v1/agent/run-events with the app token; runId = session id, status running", async () => {
    const a = await agent(); const cwd = project(true);
    const r = await runHook(start("sess-1", cwd), { NETTING_AGENT_URL: a.url, NETTING_APP_TOKEN: "app-token-not-real" });
    expect(r.code).toBe(0);
    expect(a.seen).toHaveLength(1);
    expect(a.seen[0]).toMatchObject({ method: "POST", url: "/api/v1/agent/run-events" });
    expect(a.seen[0].headers.authorization).toBe("Bearer app-token-not-real");
    const e = bodies(a)[0];
    expect(e).toMatchObject({ runId: "sess-1", type: "started", payload: { status: "running", hookEvent: "SessionStart" } });
    expect(Number.isInteger(e.seq) && e.seq >= 0).toBe(true);
    expect(Number.isNaN(Date.parse(e.ts))).toBe(false);
    expect(e.ts).toMatch(/Z$/);
  });
  it("Stop posts `ended` with a larger seq, status succeeded, and the last assistant message as payload.summary (A, at most 2000 chars)", async () => {
    const a = await agent(); const cwd = project(true); const env = { NETTING_AGENT_URL: a.url, NETTING_APP_TOKEN: "t" };
    await runHook(start("sess-2", cwd), env);
    await runHook(stop("sess-2", cwd, { last_assistant_message: "Fixed it. " + "x".repeat(5000) }), env);
    const [s, e] = bodies(a);
    expect(e).toMatchObject({ runId: "sess-2", type: "ended", payload: { status: "succeeded", hookEvent: "Stop" } });
    expect(e.seq).toBeGreaterThan(s.seq);
    expect(e.payload.summary.startsWith("Fixed it.")).toBe(true);
    expect(e.payload.summary.length).toBeLessThanOrEqual(2000);
  });
  it("is idempotent: the same payload twice sends the same (runId, seq) (seq comes from the event, not a counter or the clock)", async () => {
    const a = await agent(); const cwd = project(true); const env = { NETTING_AGENT_URL: a.url, NETTING_APP_TOKEN: "t" };
    await runHook(start("sess-3", cwd), env); await runHook(start("sess-3", cwd), env);
    const [x, y] = bodies(a);
    expect([x.runId, x.seq]).toEqual([y.runId, y.seq]);
  });
  it("opt-in only: no `.netting-opt-in` in cwd or up to the git root -> nothing posted, exit 0; found in a parent folder below the git root -> posted", async () => {
    const a = await agent(); const env = { NETTING_AGENT_URL: a.url, NETTING_APP_TOKEN: "t" };
    expect((await runHook(start("n1", project(false)), env)).code).toBe(0);
    expect(a.seen).toHaveLength(0);
    const root = project(true); const sub = join(root, "pkg", "src"); mkdirSync(sub, { recursive: true });
    await runHook(start("n2", sub), env);
    expect(a.seen).toHaveLength(1);
  });
  it("other hook events, a missing session_id and malformed stdin post nothing and exit 0", async () => {
    const a = await agent(); const cwd = project(true); const env = { NETTING_AGENT_URL: a.url, NETTING_APP_TOKEN: "t" };
    for (const p of [{ hook_event_name: "PreToolUse", session_id: "s", cwd }, { hook_event_name: "SessionStart", cwd }, "not json", ""]) expect((await runHook(p, env)).code).toBe(0);
    expect(a.seen).toHaveLength(0);
  });
  it("never fails the session: an unreachable Agent, a 500 and a hung Agent all exit 0 well within 5 s; the token never reaches stderr", async () => {
    const cwd = project(true);
    const dead = await runHook(start("e1", cwd), { NETTING_AGENT_URL: "http://127.0.0.1:9", NETTING_APP_TOKEN: "secret-token-xyz" });
    expect(dead.code).toBe(0); expect(dead.ms).toBeLessThan(5000);
    const bad = await fakeHttp(() => ({ status: 500 }));
    const r500 = await runHook(start("e2", cwd), { NETTING_AGENT_URL: bad.url, NETTING_APP_TOKEN: "secret-token-xyz" });
    expect(r500.code).toBe(0);
    const slow = createServer(() => { /* never answers */ });
    await new Promise<void>((ok) => slow.listen(0, "127.0.0.1", () => ok()));
    const slowUrl = `http://127.0.0.1:${(slow.address() as any).port}`;
    const rh = await runHook(start("e3", cwd), { NETTING_AGENT_URL: slowUrl, NETTING_APP_TOKEN: "secret-token-xyz" });
    slow.closeAllConnections(); slow.close();
    expect(rh.code).toBe(0); expect(rh.ms).toBeLessThan(5000);
    for (const x of [dead, r500, rh]) expect(x.stderr).not.toContain("secret-token-xyz");
  });
  it("round trip: what the hook posts, forwarded to core with the PC's device token, makes a manual claude-code run that ends succeeded with the summary", async () => {
    const a = await agent(); const cwd = project(true); const env = { NETTING_AGENT_URL: a.url, NETTING_APP_TOKEN: "t" };
    const core = await startSchedEnv({ seed: false });
    const u = await addUser(core, "member-1");
    const pc = await pairDevice(core, u, { kind: "pc", name: "[pc-1]" });
    await core.core.schedules.seed({ runAgents: [{ id: "claude-pc-1", name: "Claude Code [pc-1]", kind: "claude-code", defaultDeviceId: pc.deviceId, colour: "#B08968", scope: "shared", source: { type: "hook", ref: "[pc-1]" }, enabled: true }], schedules: [] });
    await runHook(start("sess-rt", cwd), env);
    await runHook(stop("sess-rt", cwd, { last_assistant_message: "Done." }), env);
    for (const e of bodies(a)) expect((await postEvent(core, e, pc.token)).status).toBeLessThan(300); // the Agent forwards unchanged (A)
    expect((await getRun(core, "sess-rt")).body).toMatchObject({ status: "succeeded", agentId: "claude-pc-1", deviceId: pc.deviceId, summary: "Done.", sessionRef: "sess-rt" });
  });
});
