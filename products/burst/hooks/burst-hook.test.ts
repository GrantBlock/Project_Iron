// SPDX-License-Identifier: AGPL-3.0-only
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { spawn } from "node:child_process";
import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFake } from "../app/fake/server";

// B11 acceptance (Lydia): the hook script against the fake. See CONTRACT-B11.md.
// A recording proxy sits between the hook and the fake, so we see exactly what the hook posts.

const HOOK = fileURLToPath(new URL("./burst-hook.mjs", import.meta.url));
type Post = { runId: string; seq: number; ts: string; type: string; payload: any; auth?: string };

let fake: { url: string; close(): Promise<void> | void };
let proxy: Server;
let proxyUrl = "";
let posts: Post[] = [];
let dirs: string[] = [];

beforeAll(async () => {
  fake = await startFake();
  proxy = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      if (req.method === "POST" && req.url?.startsWith("/api/run-events")) {
        try { posts.push({ ...JSON.parse(body.toString()), auth: req.headers.authorization }); } catch { /* ignore */ }
      }
      const u = new URL(fake.url);
      const up = httpRequest({ host: u.hostname, port: u.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.on("error", () => { res.statusCode = 502; res.end(); });
      up.end(body);
    });
  });
  await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
  proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
});
afterAll(async () => { proxy.close(); await fake.close(); });
beforeEach(async () => {
  posts = [];
  await fetch(`${fake.url}/__test/reset`, { method: "POST" });
});
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = []; });

function project(optIn: boolean) {
  const d = mkdtempSync(join(tmpdir(), "burst-hook-"));
  dirs.push(d);
  if (optIn) writeFileSync(join(d, ".burst-opt-in"), "");
  return d;
}
function runHook(payload: object, url = proxyUrl) {
  return new Promise<{ code: number | null; ms: number; stderr: string }>((resolve) => {
    const t0 = Date.now();
    const p = spawn("node", [HOOK], {
      cwd: tmpdir(), // opt-in is found via the payload's cwd, not the process cwd
      env: { ...process.env, BURST_AGENT_URL: url, BURST_TOKEN: "test-token" },
    });
    let stderr = "";
    p.stderr.on("data", (c) => (stderr += c));
    p.on("close", (code) => resolve({ code, ms: Date.now() - t0, stderr }));
    p.stdin.end(JSON.stringify(payload));
  });
}
const start = (sid: string, cwd: string) => ({ hook_event_name: "SessionStart", session_id: sid, cwd });
const stop = (sid: string, cwd: string) => ({ hook_event_name: "Stop", session_id: sid, cwd });
const runStatus = async (id: string) => (await (await fetch(`${fake.url}/api/runs/${id}`, { headers: { Authorization: "Bearer test-token" } })).json()).status;

test("SessionStart posts a started event with runId = session id; run is running", async () => {
  const cwd = project(true);
  const sid = `sess-start-${Date.now()}`;
  const r = await runHook(start(sid, cwd));
  expect(r.code).toBe(0);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ runId: sid, type: "started", auth: "Bearer test-token" });
  expect(Number.isInteger(posts[0].seq)).toBe(true);
  expect(Number.isNaN(Date.parse(posts[0].ts))).toBe(false);
  expect(await runStatus(sid)).toBe("running");
});

test("Stop posts an ended event with a later seq; run is succeeded", async () => {
  const cwd = project(true);
  const sid = `sess-stop-${Date.now()}`;
  await runHook(start(sid, cwd));
  const r = await runHook(stop(sid, cwd));
  expect(r.code).toBe(0);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toMatchObject({ runId: sid, type: "ended" });
  expect(posts[1].seq).toBeGreaterThan(posts[0].seq);
  expect(await runStatus(sid)).toBe("succeeded");
});

test("the same payload twice applies once (same runId and seq; second answer applied:false)", async () => {
  const cwd = project(true);
  const sid = `sess-dup-${Date.now()}`;
  const payload = start(sid, cwd);
  expect((await runHook(payload)).code).toBe(0);
  expect((await runHook(payload)).code).toBe(0);
  const keys = new Set(posts.map((p) => `${p.runId}#${p.seq}`));
  expect(keys.size).toBe(1);
  // replaying it straight at the fake reports a repeat
  const replay = await fetch(`${fake.url}/api/run-events`, {
    method: "POST",
    headers: { Authorization: "Bearer test-token", "content-type": "application/json" },
    body: JSON.stringify({ runId: posts[0].runId, seq: posts[0].seq, ts: posts[0].ts, type: posts[0].type, payload: posts[0].payload }),
  });
  expect((await replay.json()).applied).toBe(false);
  expect(await runStatus(sid)).toBe("running");
});

test("no .burst-opt-in file in cwd: nothing is posted, exit 0", async () => {
  const cwd = project(false);
  const sid = `sess-no-${Date.now()}`;
  expect((await runHook(start(sid, cwd))).code).toBe(0);
  expect((await runHook(stop(sid, cwd))).code).toBe(0);
  expect(posts).toHaveLength(0);
});

test("server down: exit code 0 within 5 s", async () => {
  const cwd = project(true);
  const r = await runHook(start(`sess-down-${Date.now()}`, cwd), "http://127.0.0.1:1");
  expect(r.code).toBe(0);
  expect(r.ms).toBeLessThan(5000);
});
