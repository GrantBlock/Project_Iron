// SPDX-License-Identifier: AGPL-3.0-only
// Shared by the NT15 security tests. Synthetic data only. See TEST-CONTRACT.md "NT15".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";

export type SecCore = ReturnType<typeof createCore>;
export const HOST_OK = "[netting-host]";
export const ALLOWED = ["127.0.0.1", "localhost", HOST_OK];
const open: SecCore[] = [];
export async function closeAll() { while (open.length) await open.pop()!.close(); }

export interface LogSink { lines: string[]; stream: { write(m: string): void }; text(): string }
export function logSink(): LogSink {
  const lines: string[] = [];
  return { lines, stream: { write: (m: string) => void lines.push(String(m)) }, text: () => lines.join("\n") };
}

/** Start a core on loopback with the test hook and a bootstrap admin (A: `allowedHosts`, `logger` are the NT15 options). */
export async function start(o: { logger?: { level: string; stream: { write(m: string): void } } } = {}) {
  const core = createCore({
    dataDir: mkdtempSync(join(tmpdir(), "nt15-")), host: "127.0.0.1", port: 0, allowedHosts: ALLOWED,
    testHook: true, bootstrapAdmin: true, ...(o.logger ? { logger: o.logger } : {}),
  } as any);
  open.push(core);
  await core.listen();
  const call = async (method: string, path: string, opts: { token?: string | null; body?: unknown; ip?: string; host?: string; raw?: string; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { host: opts.host ?? "127.0.0.1", ...(opts.headers ?? {}) };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.raw !== undefined) headers["content-type"] = "application/json";
    const res = await core.app.inject({
      method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers,
      payload: opts.raw ?? (opts.body === undefined ? undefined : (opts.body as any)), remoteAddress: opts.ip ?? "10.0.0.7",
    });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* not JSON */ }
    return { status: res.statusCode, body, text: res.body };
  };
  const boot = (await call("GET", "/__netting/bootstrap")).body as { userId: string; token: string };
  return { core, call, adminToken: boot.token, adminUserId: boot.userId };
}
export type Sec = Awaited<ReturnType<typeof start>>;

/** Pairs a device (kind pc by default) and returns its token. */
export async function pair(s: Sec, userId: string, kind: "pc" | "phone" | "browser" = "pc") {
  const c = await s.call("POST", "/pairing-codes", { token: s.adminToken, body: { kind, userId } });
  const r = await s.call("POST", "/devices/pair", { body: { code: c.body.code, name: "[pc-1]", kind, os: "linux" } });
  return r.body as { deviceId: string; token: string; scopes: string[] };
}
