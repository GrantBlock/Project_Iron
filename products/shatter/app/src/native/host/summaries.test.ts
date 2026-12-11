// @vitest-environment node
// T6 acceptance (Lydia, written before the code): summaries on the Shatter host (D8, D19, D22, D27). Real HTTP on
// 127.0.0.1, ephemeral port, temp save location. Auth as T2: header `x-shatter-key`, 401 before anything else.
//
// What the app must provide:
//   `src/native/summary.ts` (no Node or Electron imports; shared with the renderer)
//     SUMMARY_SOURCES = ["hook", "pasted", "grant"]       (SPEC "Data model"; a captured or pasted reply is "pasted")
//     SummarySchema (zod), type Summary = {
//       id: string;                       [A-Za-z0-9_-]{1,128}, made by the host
//       sessionId: string;
//       name: string;                     the file's stem, e.g. "2026-12-11-1"
//       source: "hook" | "pasted" | "grant";
//       requestedAt: string;              ISO 8601: the body's requestedAt, else the time it was saved
//       savedAt: string;                  ISO 8601, stamped by the host
//       savedTo: string;                  "summaries/<YYYY-MM-DD>-<n>.md", relative to the session's folder (A)
//       size: number;                     UTF-8 bytes of the body
//     }                                   (A: the Markdown body is not in the object; it is the file, GET below)
//     NewSummarySchema, type NewSummary = { body: string (1 byte to 1 MB, not only spaces); source: Summary["source"];
//       requestedAt?: string (ISO 8601) }
//   `src/native/host/server.ts` adds (auth as every route):
//     POST /sessions/:id/summaries   JSON NewSummary → 201 Summary | 400 bad JSON/fields | 404 no such session
//                                    | 422 the body is flagged by classify() (src/native/safety.ts): nothing stored
//                                    The file <save>/<slug>/summaries/<date>-<n>.md holds exactly the body (UTF-8).
//                                    <date> = the host's local date (A); <n> = 1, 2, 3 … the next free number that day.
//     GET  /sessions/:id/summaries   → 200 Summary[] oldest first (read from disk: they survive a host restart) | 404
//     GET  /sessions/:id/summaries/:summaryId → 200 the body, content-type text/markdown | 404
//     GET  /events                   adds "event: summary-added\ndata: <Summary JSON>\n\n" for every stored summary
//   `src/native/client/index.ts`, ShatterClient adds:
//     addSummary(sessionId: string, summary: NewSummary): Promise<Summary>   rejects with ShatterHttpError on non-2xx
//     listSummaries(sessionId: string): Promise<Summary[]>
//     summaryBody(sessionId: string, summaryId: string): Promise<string>
//     subscribe(onEvent) also delivers { type: "summary-added"; summary: Summary }
//
// Secret-looking strings are built at run time here, so the public repository never holds one.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ShatterHttpError, createClient } from "../client/index";
import { SUMMARY_SOURCES, SummarySchema, type Summary } from "../summary";
import { hashPassword } from "./access";
import { createHostServer } from "./server";
import { createStorage } from "./storage";

const PASSWORD = "t6-access-password";
const fixtures = fileURLToPath(new URL("../../../tests/fixtures/inbox/", import.meta.url));
const SUMMARY = readFileSync(fixtures + "summary.md", "utf8");
const rnd = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") =>
  Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join("");
const ghToken = "gh" + "p_" + rnd(36);

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Today's local date at the start and end of a test (either is right across midnight). */
const dates = () => [localDate(), localDate(new Date(Date.now() + 60_000))];

async function startHost(root?: string) {
  const dir = root ?? realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t6-host-")));
  if (!root) cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const storage = createStorage({ fs, path, root: dir });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const baseUrl = `http://127.0.0.1:${port}`;
  const client = createClient({ baseUrl, password: PASSWORD });
  return { root: dir, baseUrl, client, server };
}

const raw = (baseUrl: string, route: string, init: RequestInit & { key?: string | null } = {}) => {
  const { key = PASSWORD, headers, ...rest } = init;
  const h = new Headers(headers);
  if (key !== null) h.set("x-shatter-key", key);
  return fetch(baseUrl + route, { ...rest, headers: h });
};
const post = (baseUrl: string, sessionId: string, body: unknown, key: string | null = PASSWORD) =>
  raw(baseUrl, `/sessions/${encodeURIComponent(sessionId)}/summaries`, { method: "POST", key, headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("T6 host: summaries", () => {
  it("exports the sources", () => {
    expect(SUMMARY_SOURCES).toEqual(["hook", "pasted", "grant"]);
  });

  it("POST stores the body as <save>/<slug>/summaries/<date>-<n>.md and answers the Summary", async () => {
    const { baseUrl, root, client } = await startHost();
    const s = await client.create({ name: "Bracket review" });
    const res = await post(baseUrl, s.id, { body: SUMMARY, source: "hook" });
    expect(res.status).toBe(201);
    const sum = SummarySchema.parse(await res.json());
    const day = dates();
    expect(sum).toMatchObject({ sessionId: s.id, source: "hook", size: Buffer.byteLength(SUMMARY) });
    expect(sum.id).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(day.map((d) => `summaries/${d}-1.md`)).toContain(sum.savedTo);
    expect(sum.name).toBe(path.basename(sum.savedTo, ".md"));
    expect(Number.isNaN(Date.parse(sum.savedAt))).toBe(false);
    expect(sum.requestedAt).toBe(sum.savedAt);
    const file = path.join(root, s.slug, sum.savedTo);
    expect(readFileSync(file, "utf8")).toBe(SUMMARY);
  });

  it("numbers summaries of the same day 1, 2, 3 and lists them oldest first", async () => {
    const { baseUrl, root, client } = await startHost();
    const s = await client.create({ name: "Pump housing" });
    const saved: Summary[] = [];
    for (const [i, source] of (["hook", "pasted", "grant"] as const).entries()) {
      saved.push(await client.addSummary(s.id, { body: `# Summary ${i + 1}\n`, source, requestedAt: "2026-12-11T10:00:00.000Z" }));
    }
    expect(saved.map((x) => x.savedTo.replace(/\d{4}-\d{2}-\d{2}/, "D"))).toEqual(["summaries/D-1.md", "summaries/D-2.md", "summaries/D-3.md"]);
    expect(saved.map((x) => x.source)).toEqual(["hook", "pasted", "grant"]);
    expect(saved.every((x) => x.requestedAt === "2026-12-11T10:00:00.000Z")).toBe(true);
    expect(new Set(saved.map((x) => x.id)).size).toBe(3);
    expect((await client.listSummaries(s.id)).map((x) => x.id)).toEqual(saved.map((x) => x.id));
    expect(readdirSync(path.join(root, s.slug, "summaries")).filter((n) => n.endsWith(".md")).sort()).toEqual(saved.map((x) => path.basename(x.savedTo)).sort());
    expect(await client.summaryBody(s.id, saved[1].id)).toBe("# Summary 2\n");
  });

  it("GET one summary answers the Markdown body as text/markdown", async () => {
    const { baseUrl, client } = await startHost();
    const s = await client.create({ name: "Bracket review" });
    const sum = await client.addSummary(s.id, { body: SUMMARY, source: "pasted" });
    const r = await raw(baseUrl, `/sessions/${s.id}/summaries/${sum.id}`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^text\/markdown/);
    expect(await r.text()).toBe(SUMMARY);
    const missing = await raw(baseUrl, `/sessions/${s.id}/summaries/nope`);
    expect(missing.status).toBe(404);
    await missing.body?.cancel();
  });

  it("summaries survive a host restart", async () => {
    const first = await startHost();
    const s = await first.client.create({ name: "Bracket review" });
    const a = await first.client.addSummary(s.id, { body: "# A\n", source: "hook" });
    const b = await first.client.addSummary(s.id, { body: "# B\n", source: "grant" });
    await first.server.close();
    const second = await startHost(first.root);
    const list = await second.client.listSummaries(s.id);
    expect(list.map((x) => SummarySchema.parse(x))).toEqual([a, b]);
    expect(await second.client.summaryBody(s.id, b.id)).toBe("# B\n");
  });

  it("refuses bad input with 400, an unknown session with 404, and stores nothing", async () => {
    const { baseUrl, root, client } = await startHost();
    const s = await client.create({ name: "Bracket review" });
    for (const body of ["{not json", {}, { body: "", source: "hook" }, { body: "   \n ", source: "hook" }, { body: "# x", source: "api" }, { body: "# x" }, { body: 42, source: "hook" }, { body: "# x", source: "hook", requestedAt: "yesterday" }]) {
      const r = await post(baseUrl, s.id, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      await r.body?.cancel();
    }
    const r404 = await post(baseUrl, "no-such-session", { body: "# x", source: "hook" });
    expect(r404.status).toBe(404);
    await r404.body?.cancel();
    const list404 = await raw(baseUrl, "/sessions/no-such-session/summaries");
    expect(list404.status).toBe(404);
    await list404.body?.cancel();
    expect(await client.listSummaries(s.id)).toEqual([]);
    const dir = path.join(root, s.slug, "summaries");
    expect(fs.existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".md")) : []).toEqual([]);
  });

  it("refuses a summary holding a secret with 422 and stores nothing (safety filter)", async () => {
    const { baseUrl, root, client } = await startHost();
    const s = await client.create({ name: "Bracket review" });
    const r = await post(baseUrl, s.id, { body: `# Summary\n\nUsed ${ghToken} to push.`, source: "hook" });
    expect(r.status).toBe(422);
    const text = await r.text();
    expect(text).not.toContain(ghToken);
    expect(await client.listSummaries(s.id)).toEqual([]);
    const dir = path.join(root, s.slug, "summaries");
    expect(fs.existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".md")) : []).toEqual([]);
    await expect(client.addSummary(s.id, { body: ghToken, source: "pasted" })).rejects.toMatchObject({ status: 422 });
    await expect(client.addSummary(s.id, { body: ghToken, source: "pasted" })).rejects.toBeInstanceOf(ShatterHttpError);
  });

  it("needs the access password (401 before anything else)", async () => {
    const { baseUrl, client } = await startHost();
    const s = await client.create({ name: "Bracket review" });
    for (const key of [null, "wrong"]) {
      const p = await post(baseUrl, s.id, { body: "# x", source: "hook" }, key);
      expect(p.status).toBe(401);
      await p.body?.cancel();
      const g = await raw(baseUrl, `/sessions/${s.id}/summaries`, { key });
      expect(g.status).toBe(401);
      await g.body?.cancel();
      const g404 = await raw(baseUrl, `/sessions/nope/summaries/x`, { key });
      expect(g404.status).toBe(401);
      await g404.body?.cancel();
    }
    expect(await client.listSummaries(s.id)).toEqual([]);
  });

  it("pushes summary-added on /events (wire format) and through client.subscribe", async () => {
    const { baseUrl, client } = await startHost();
    const s = await client.create({ name: "Bracket review" });

    const got: Summary[] = [];
    const stop = await client.subscribe((e) => {
      if ((e as { type: string }).type === "summary-added") got.push((e as unknown as { summary: Summary }).summary);
    });
    cleanups.push(() => stop());

    const ctl = new AbortController();
    cleanups.push(() => ctl.abort());
    const res = await raw(baseUrl, "/events", { signal: ctl.signal });
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    let wire = "";
    const reading = (async () => {
      const dec = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true as const }));
        if (done) return;
        wire += dec.decode(value, { stream: true });
        if (wire.includes("event: summary-added\n") && wire.slice(wire.indexOf("event: summary-added\n")).includes("\n\n")) return;
      }
    })();

    const sum = await client.addSummary(s.id, { body: SUMMARY, source: "hook" });
    await Promise.race([reading, new Promise((r) => setTimeout(r, 3000))]);
    const block = wire.slice(wire.indexOf("event: summary-added\n")).split("\n\n")[0];
    expect(block.split("\n")[0]).toBe("event: summary-added");
    const data = JSON.parse(block.split("\n").find((l) => l.startsWith("data: "))!.slice(6));
    expect(SummarySchema.parse(data)).toEqual(sum);

    const deadline = Date.now() + 3000;
    while (got.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
    expect(got).toEqual([sum]);
  });
});
