// @vitest-environment node
// T4 acceptance (Lydia, written before the code): communal clips on the Shatter host (T2 server, real HTTP on
// 127.0.0.1, ephemeral port, temp save location). Auth as T2: header `x-shatter-key`, 401 before anything else.
//
// What the app must provide:
//   `src/native/clip.ts` (no Node or Electron imports; shared with the renderer)
//     CLIP_TYPES = ["text", "markdown", "image", "snip", "file"]; CLIP_ORIGINS = ["collide", "claude-app",
//       "chatgpt-app", "claude-code", "other-app"] (SPEC "Data model")
//     ClipSchema (zod), type Clip = {
//       id: string;                       [A-Za-z0-9_-]{1,128}, made by the host
//       sessionId: string;
//       type: "snip" | "markdown" | ... (CLIP_TYPES);
//       origin: "collide" | ... (CLIP_ORIGINS);
//       name: string;                     the markup folder's or .md file's name
//       sourcePC: string;                 the node that sent it
//       createdAt: string;                ISO 8601, stamped by the host when it stored the clip
//       scope: "communal";
//       pullOnly: boolean;                true: only listed (a file over 100 MB, D20); no file stored on the host
//       flagged: boolean;                 always false for a stored clip (flagged ones are refused)
//       files: { name: string; size: number }[];
//     }
//     NewClipSchema, type NewClip = {     the POST body
//       type: "snip" | "markdown"; origin: Clip["origin"]; name: string (1–200); sourcePC: string (1–128);
//       pullOnly?: boolean;
//       files: { name: string; size?: number; data?: string /* base64 */ }[];
//     }
//       snip: files named only source.png, annotations.json, export.png; source.png and annotations.json required.
//       markdown: exactly one file, a plain "*.md" name. No "/", "\", ".." or leading "." in any name.
//       Not pullOnly: every file has data (size = decoded length). pullOnly: no data; size given.
//   `src/native/host/server.ts` adds (auth as every route):
//     POST /sessions/:id/clips   JSON NewClip → 201 Clip | 400 bad JSON/fields | 404 no such session
//                                | 422 a markdown clip whose text classify() (src/native/safety.ts) flags: nothing stored
//                                Bodies far larger than T2's 1 MB are accepted here (a 3 MB image is tested; A: up to the
//                                100 MB pin limit in base64).
//     GET  /sessions/:id/clips   → 200 Clip[] oldest first (read from disk: they survive a host restart) | 404
//     GET  /sessions/:id/clips/:clipId/files/:name → 200 the bytes (content-type image/png, application/json,
//                                text/markdown by extension) | 404 (no such clip or file, a pullOnly clip's file)
//     GET  /events               adds "event: clip-added\ndata: <Clip JSON>\n\n" for every stored clip
//   Stored under the session's folder (D19): <save>/<slug>/clips/<clipId>.json (the Clip) and
//     <save>/<slug>/clips/<clipId>/<file name> (the bytes).
//   `src/native/client/index.ts`, ShatterClient adds:
//     addClip(sessionId: string, clip: NewClip): Promise<Clip>
//     listClips(sessionId: string): Promise<Clip[]>
//     clipFile(sessionId: string, clipId: string, name: string): Promise<Uint8Array>
//     subscribe(onEvent) also delivers { type: "clip-added"; clip: Clip }
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ClipSchema, type Clip } from "../clip";
import { createClient } from "../client/index";
import { hashPassword } from "./access";
import { createHostServer } from "./server";
import { createStorage } from "./storage";

const PASSWORD = "t4-access-password";
const fixtures = fileURLToPath(new URL("../../../tests/fixtures/collide/", import.meta.url));
const ANNOTATIONS = readFileSync(fixtures + "annotations.json");
const NOTES = readFileSync(fixtures + "notes.md");
const PNG = readFileSync(fileURLToPath(new URL("../../../../../collide/app/tests/fixtures/sample-400x300.png", import.meta.url)));
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function startHost(root?: string) {
  if (!root) {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t4-host-")));
    const r = root;
    cleanups.push(() => rmSync(r, { recursive: true, force: true }));
  }
  const storage = createStorage({ fs, path, root });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const baseUrl = `http://127.0.0.1:${port}`;
  return { root, storage, server, baseUrl, client: createClient({ baseUrl, password: PASSWORD }) };
}

const raw = (baseUrl: string, route: string, init: RequestInit & { key?: string | null } = {}) => {
  const { key = PASSWORD, headers, ...rest } = init;
  const h = new Headers(headers);
  if (key !== null) h.set("x-shatter-key", key);
  return fetch(baseUrl + route, { ...rest, headers: h });
};
const post = (baseUrl: string, sessionId: string, body: unknown, key?: string | null) =>
  raw(baseUrl, `/sessions/${encodeURIComponent(sessionId)}/clips`, { method: "POST", key, headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

const snipBody = (over: Record<string, unknown> = {}) => ({
  type: "snip",
  origin: "collide",
  name: "markup-2026-12-11-0930",
  sourcePC: "pc-2",
  files: [
    { name: "source.png", data: b64(PNG) },
    { name: "annotations.json", data: b64(ANNOTATIONS) },
    { name: "export.png", data: b64(PNG) },
  ],
  ...over,
});
const mdBody = (text: Uint8Array | string = NOTES, over: Record<string, unknown> = {}) => ({
  type: "markdown",
  origin: "collide",
  name: "notes.md",
  sourcePC: "pc-2",
  files: [{ name: "notes.md", data: b64(typeof text === "string" ? Buffer.from(text) : text) }],
  ...over,
});

const isoNear = (iso: string, t0: number) => {
  expect(new Date(iso).toISOString()).toBe(iso);
  expect(Date.parse(iso)).toBeGreaterThanOrEqual(t0 - 1000);
  expect(Date.parse(iso)).toBeLessThanOrEqual(Date.now() + 1000);
};

describe("T4 host: clips routes", () => {
  it("needs the access password on every clips route (401)", async () => {
    const { baseUrl, client } = await startHost();
    const s = await client.create({ name: "Auth" });
    for (const key of [null, "", "wrong"]) {
      const r1 = await post(baseUrl, s.id, snipBody(), key);
      expect(r1.status).toBe(401);
      await r1.body?.cancel();
      for (const route of [`/sessions/${s.id}/clips`, `/sessions/${s.id}/clips/x/files/source.png`]) {
        const r = await raw(baseUrl, route, { key });
        expect(r.status, route).toBe(401);
        await r.body?.cancel();
      }
    }
    expect(await client.listClips(s.id)).toEqual([]);
  });

  it("POST stores a snip clip under <save>/<slug>/clips/, stamps it, and GET gives it and its files", async () => {
    const { baseUrl, client, root } = await startHost();
    const s = await client.create({ name: "Bracket" });
    const t0 = Date.now();
    const res = await post(baseUrl, s.id, snipBody());
    expect(res.status).toBe(201);
    const clip = ClipSchema.parse(await res.json());
    expect(clip).toMatchObject({
      sessionId: s.id,
      type: "snip",
      origin: "collide",
      name: "markup-2026-12-11-0930",
      sourcePC: "pc-2",
      scope: "communal",
      pullOnly: false,
      flagged: false,
      files: [
        { name: "source.png", size: PNG.length },
        { name: "annotations.json", size: ANNOTATIONS.length },
        { name: "export.png", size: PNG.length },
      ],
    });
    expect(clip.id).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    isoNear(clip.createdAt, t0);

    const dir = path.join(root, s.slug, "clips");
    expect(JSON.parse(fs.readFileSync(path.join(dir, `${clip.id}.json`), "utf8"))).toEqual(clip);
    expect(Buffer.compare(fs.readFileSync(path.join(dir, clip.id, "source.png")), PNG)).toBe(0);
    expect(Buffer.compare(fs.readFileSync(path.join(dir, clip.id, "annotations.json")), ANNOTATIONS)).toBe(0);
    expect(Buffer.compare(fs.readFileSync(path.join(dir, clip.id, "export.png")), PNG)).toBe(0);

    expect(await client.listClips(s.id)).toEqual([clip]);
    const png = await raw(baseUrl, `/sessions/${s.id}/clips/${clip.id}/files/source.png`);
    expect(png.status).toBe(200);
    expect(png.headers.get("content-type")).toMatch(/^image\/png/);
    expect(Buffer.compare(Buffer.from(await png.arrayBuffer()), PNG)).toBe(0);
    const ann = await raw(baseUrl, `/sessions/${s.id}/clips/${clip.id}/files/annotations.json`);
    expect(ann.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await ann.json()).toEqual(JSON.parse(ANNOTATIONS.toString("utf8")));
    expect(Buffer.compare(Buffer.from(await client.clipFile(s.id, clip.id, "export.png")), PNG)).toBe(0);
  });

  it("POST stores a markdown clip; the file is served as text/markdown", async () => {
    const { baseUrl, client, root } = await startHost();
    const s = await client.create({ name: "Notes" });
    const clip = await client.addClip(s.id, mdBody() as never);
    expect(ClipSchema.parse(clip)).toMatchObject({ type: "markdown", origin: "collide", name: "notes.md", sourcePC: "pc-2", pullOnly: false, files: [{ name: "notes.md", size: NOTES.length }] });
    expect(fs.readFileSync(path.join(root, s.slug, "clips", clip.id, "notes.md"))).toEqual(NOTES);
    const res = await raw(baseUrl, `/sessions/${s.id}/clips/${clip.id}/files/notes.md`);
    expect(res.headers.get("content-type")).toMatch(/^text\/markdown/);
    expect(await res.text()).toBe(NOTES.toString("utf8"));
  });

  it("every stored clip is pushed as clip-added over /events (raw SSE and the client)", async () => {
    const { baseUrl, client } = await startHost();
    const s = await client.create({ name: "Push" });
    const got: { type: string; clip?: Clip }[] = [];
    const stop = await createClient({ baseUrl, password: PASSWORD }).subscribe((e) => void got.push(e as never));
    cleanups.push(() => stop());

    const res = await raw(baseUrl, "/events");
    const reader = res.body!.getReader();
    cleanups.push(() => reader.cancel().then(() => undefined, () => undefined));
    let text = "";
    const t0 = Date.now();
    const clip = await client.addClip(s.id, snipBody() as never);
    while (!/event: clip-added\ndata: .*\n\n/.test(text)) {
      if (Date.now() - t0 > 2000) throw new Error(`no clip-added within 2 s: ${text}`);
      const { value, done } = await reader.read();
      if (done) throw new Error(`stream ended: ${text}`);
      text += new TextDecoder().decode(value);
    }
    expect(JSON.parse(/event: clip-added\ndata: (.*)\n\n/.exec(text)![1])).toEqual(clip);
    await expect.poll(() => got.find((e) => e.type === "clip-added"), { timeout: 2000 }).toEqual({ type: "clip-added", clip });
  });

  it("refuses bad clips with 400, an unknown session with 404, and stores nothing", async () => {
    const { baseUrl, client, root } = await startHost();
    const s = await client.create({ name: "Strict" });
    const bad: unknown[] = [
      "{not json",
      {},
      snipBody({ type: "nope" }),
      snipBody({ origin: "somewhere" }),
      snipBody({ name: "" }),
      snipBody({ sourcePC: "" }),
      snipBody({ files: [] }),
      snipBody({ files: [{ name: "source.png", data: b64(PNG) }] }),
      snipBody({ files: [{ name: "source.png", data: b64(PNG) }, { name: "annotations.json", data: b64(ANNOTATIONS) }, { name: "../evil.png", data: b64(PNG) }] }),
      snipBody({ files: [{ name: "source.png", data: b64(PNG) }, { name: "annotations.json" }] }),
      mdBody(NOTES, { files: [{ name: "../../notes.md", data: b64(NOTES) }] }),
      mdBody(NOTES, { files: [{ name: "sub\\notes.md", data: b64(NOTES) }] }),
      mdBody(NOTES, { files: [{ name: ".hidden.md", data: b64(NOTES) }] }),
      mdBody(NOTES, { files: [{ name: "notes.exe", data: b64(NOTES) }] }),
      mdBody(NOTES, { files: [{ name: "a.md", data: b64(NOTES) }, { name: "b.md", data: b64(NOTES) }] }),
    ];
    for (const body of bad) {
      const r = await post(baseUrl, s.id, body);
      expect(r.status, JSON.stringify(body).slice(0, 200)).toBe(400);
      await r.body?.cancel();
    }
    const r404 = await post(baseUrl, "no-such-session", snipBody());
    expect(r404.status).toBe(404);
    await r404.body?.cancel();
    expect((await raw(baseUrl, "/sessions/no-such-session/clips")).status).toBe(404);

    expect(await client.listClips(s.id)).toEqual([]);
    const clipsDir = path.join(root, s.slug, "clips");
    expect(fs.existsSync(clipsDir) ? fs.readdirSync(clipsDir) : []).toEqual([]);
    const all = (fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => f.includes("evil"));
    expect(all).toEqual([]);

    const ok = await client.addClip(s.id, snipBody() as never);
    for (const route of [
      `/sessions/${s.id}/clips/no-such-clip/files/source.png`,
      `/sessions/${s.id}/clips/${ok.id}/files/nope.png`,
      `/sessions/${s.id}/clips/${ok.id}/files/..%2F${ok.id}.json`,
      `/sessions/${s.id}/clips/..%2F..%2F/files/session.json`,
    ]) {
      const r = await raw(baseUrl, route);
      expect(r.status, route).not.toBe(200);
      await r.body?.cancel();
    }
  });

  it("a markdown clip holding a secret is refused (422): never stored, never pushed", async () => {
    const { baseUrl, client, root } = await startHost();
    const s = await client.create({ name: "Safe" });
    const got: { type: string }[] = [];
    const stop = await client.subscribe((e) => void got.push(e as never));
    cleanups.push(() => stop());
    const token = "sk-" + "proj-" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4";
    const r = await post(baseUrl, s.id, mdBody(`# Keys\n\n${token}\n`));
    expect(r.status).toBe(422);
    await r.body?.cancel();
    await new Promise((res) => setTimeout(res, 300));
    expect(got.filter((e) => e.type === "clip-added")).toEqual([]);
    expect(await client.listClips(s.id)).toEqual([]);
    const clipsDir = path.join(root, s.slug, "clips");
    expect(fs.existsSync(clipsDir) ? fs.readdirSync(clipsDir) : []).toEqual([]);
  });

  it("accepts a clip far above T2's 1 MB body cap (a 3 MB image)", async () => {
    const { client } = await startHost();
    const s = await client.create({ name: "Big" });
    const big = Buffer.concat([PNG, crypto.randomBytes(3 * 1024 * 1024)]);
    const clip = await client.addClip(s.id, snipBody({ files: [{ name: "source.png", data: b64(big) }, { name: "annotations.json", data: b64(ANNOTATIONS) }] }) as never);
    expect(clip.files[0]).toEqual({ name: "source.png", size: big.length });
    expect(Buffer.compare(Buffer.from(await client.clipFile(s.id, clip.id, "source.png")), big)).toBe(0);
  });

  it("a pullOnly clip (over 100 MB, D20) is listed with its sizes but no file is stored", async () => {
    const { baseUrl, client, root } = await startHost();
    const s = await client.create({ name: "Pull" });
    const size = 150 * 1024 * 1024;
    const clip = await client.addClip(s.id, mdBody(NOTES, { name: "huge.md", pullOnly: true, files: [{ name: "huge.md", size }] }) as never);
    expect(clip).toMatchObject({ pullOnly: true, files: [{ name: "huge.md", size }] });
    expect(fs.existsSync(path.join(root, s.slug, "clips", clip.id, "huge.md"))).toBe(false);
    const r = await raw(baseUrl, `/sessions/${s.id}/clips/${clip.id}/files/huge.md`);
    expect(r.status).toBe(404);
    await r.body?.cancel();
    expect((await client.listClips(s.id)).map((c) => c.id)).toEqual([clip.id]);
  });

  it("lists clips oldest first, per session, and again after a host restart", async () => {
    const first = await startHost();
    const a = await first.client.create({ name: "A" });
    const b = await first.client.create({ name: "B" });
    const c1 = await first.client.addClip(a.id, snipBody({ name: "one" }) as never);
    await new Promise((r) => setTimeout(r, 5));
    const c2 = await first.client.addClip(a.id, mdBody(NOTES, { name: "two.md", files: [{ name: "two.md", data: b64(NOTES) }] }) as never);
    const c3 = await first.client.addClip(b.id, snipBody({ name: "three" }) as never);
    expect((await first.client.listClips(a.id)).map((c) => c.name)).toEqual(["one", "two.md"]);
    expect((await first.client.listClips(b.id)).map((c) => c.id)).toEqual([c3.id]);
    await first.server.close();

    const again = await startHost(first.root);
    expect(await again.client.listClips(a.id)).toEqual([c1, c2]);
    expect(Buffer.compare(Buffer.from(await again.client.clipFile(a.id, c1.id, "source.png")), PNG)).toBe(0);
  });
});
