// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the T2 contract tests (Lydia). Test-only; see ../CONTRACT-TESTS.md for the contract.
import { expect } from "vitest";
import type { ZodType } from "zod";
import type { Clip } from "../../src/contract";

export interface Res {
  status: number;
  headers: Headers;
  text: string;
  json: unknown;
  bytes: Uint8Array;
}

/** One HTTP call. A JSON `body` is sent as application/json; a string or Uint8Array `body` is sent as is. */
export async function call(
  base: string,
  method: string,
  path: string,
  opts: { body?: unknown; headers?: Record<string, string>; token?: string; raw?: boolean } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: string | Blob | undefined;
  if (opts.body !== undefined) {
    if (opts.raw || typeof opts.body === "string" || opts.body instanceof Uint8Array) {
      body = typeof opts.body === "string" ? opts.body : new Blob([opts.body as Uint8Array<ArrayBuffer>]);
    } else {
      body = JSON.stringify(opts.body);
      headers["content-type"] ??= "application/json";
    }
  }
  const res = await fetch(base + path, { method, headers, body });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  let json: unknown = undefined;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: res.headers, text, json, bytes };
}

export const get = (base: string, path: string, opts?: Parameters<typeof call>[3]) => call(base, "GET", path, opts);
export const post = (base: string, path: string, body?: unknown, opts?: Parameters<typeof call>[3]) =>
  call(base, "POST", path, { ...opts, body: body ?? {} });
export const put = (base: string, path: string, body?: unknown, opts?: Parameters<typeof call>[3]) =>
  call(base, "PUT", path, { ...opts, body });
export const del = (base: string, path: string, opts?: Parameters<typeof call>[3]) => call(base, "DELETE", path, opts);

export const q = (params: Record<string, string>) => "?" + new URLSearchParams(params).toString();

/** Asserts `value` passes `schema`, with the zod issues in the failure message. */
export function expectSchema<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  expect(r.success, r.success ? "" : JSON.stringify(r.error.issues)).toBe(true);
  return (r as { data: T }).data;
}

/** Any error answer (400/401/403/404/409/502): `{ error: { code, message } }`. */
export function expectError(res: Res, status: number, code?: string): void {
  expect(res.status).toBe(status);
  const e = (res.json as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  expect(typeof e?.code).toBe("string");
  expect(typeof e?.message).toBe("string");
  if (code) expect(e?.code).toBe(code);
}

let counter = 0;
const uid = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** A clean text clip. Synthetic. */
export function makeClip(over: Partial<Clip> = {}): Clip {
  return {
    id: `clip-${uid()}`,
    deviceId: "dev-test",
    sourceApp: "other-app",
    capturedAt: "2026-12-12T10:00:00.000Z",
    type: "text",
    content: "hello clip",
    preview: "hello clip",
    size: 10,
    sha256: "a".repeat(64),
    filter: { status: "clean" },
    ...over,
  } as Clip;
}

/** A masked or blocked stub: no content. */
export function stubClip(status: "masked" | "blocked", over: Partial<Clip> = {}): Clip {
  const c = makeClip({
    filter: { status, reason: status === "masked" ? "secret-pattern" : "os-private", rule: "test-rule" },
    preview: "[hidden]",
    ...over,
  });
  delete (c as { content?: string }).content;
  return c;
}

export interface SseEvent {
  event: string;
  data: unknown;
}

/**
 * Opens `${base}/v1/events`, waits until the server has sent the response headers (the fakes flush them at once and
 * write a `: connected` comment), runs `trigger`, and resolves with the first event for which `match` is true.
 * Rejects after `timeoutMs`. Frames are `event: <type>\ndata: <json>\n\n`, and the JSON has `type` = the event name.
 */
export async function eventAfter(
  base: string,
  trigger: () => unknown | Promise<unknown>,
  match: (data: Record<string, unknown>) => boolean,
  timeoutMs = 5000,
): Promise<Record<string, unknown>> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/v1/events`, { headers: { accept: "text/event-stream" }, signal: ctl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toMatch(/^text\/event-stream/);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    await trigger();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error("event stream closed before a matching event");
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
        if (!dataLine) continue;
        const data = JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;
        const name = frame.split("\n").find((l) => l.startsWith("event:"))?.slice(6).trim();
        expect(name).toBe(data.type);
        if (match(data)) return data;
      }
    }
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
}

/** Polls `fn` every 100 ms until it returns true; fails after `ms`. */
export async function until(fn: () => Promise<boolean> | boolean, ms = 5000, what = "condition"): Promise<void> {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const enc = (s: string) => new TextEncoder().encode(s);
export const b64 = (s: string | Uint8Array) => Buffer.from(typeof s === "string" ? enc(s) : s).toString("base64");
