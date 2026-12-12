// @vitest-environment node
// T5 acceptance (Lydia, written before the code): the host's communal clipboard grows for pinned copies (D6, D7) and
// Unpin. T4's contract (host/clips.test.ts) still holds; real HTTP on 127.0.0.1, ephemeral port, temp save location.
//
// What the app must provide:
//   `src/native/clip.ts`: NewClip (the POST body) also takes
//     type "text"   exactly one file, a plain "*.txt" name             (a pinned plain-text copy: "clip.txt")
//     type "image"  exactly one file, a plain "*.png" name             (a pinned image: "image.png"; A: PNG only)
//     type "file"   exactly one file, any plain name                   (a pinned copied file, by its base name)
//     origin any of CLIP_ORIGINS for every type ("claude-app", "chatgpt-app", "claude-code", "other-app", "collide")
//     flagged?: boolean   true → 422, nothing stored (a masked clip is never pinned, improvement 9)
//     Name rules as T4: no "/", "\", ".." or leading "." in a file name.
//   `src/native/host/server.ts`:
//     POST /sessions/:id/clips   as T4, plus: 422 when the body says flagged: true, or when a "text" or "markdown"
//                                clip's content is flagged by classify(); nothing stored, nothing pushed.
//     GET  .../files/:name       content-type by extension as T4, plus text/plain for .txt and
//                                application/octet-stream for anything else.
//     DELETE /sessions/:id/clips/:clipId   (Unpin) → 204: removes <save>/<slug>/clips/<clipId>.json and
//                                <clipId>/; pushes "event: clip-removed\ndata: {\"id\":…,\"sessionId\":…}\n\n" on
//                                /events | 404 no such session or clip | 401 as every route.
//   `src/native/client/index.ts`, ShatterClient adds:
//     removeClip(sessionId: string, clipId: string): Promise<void>      rejects with ShatterHttpError (status) on non-2xx
//     subscribe(onEvent) also delivers { type: "clip-removed"; id: string; sessionId: string }
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ClipSchema } from "../clip";
import { ShatterHttpError, createClient } from "../client/index";
import { hashPassword } from "./access";
import { createHostServer } from "./server";
import { createStorage } from "./storage";

const PASSWORD = "t5-access-password";
const b64 = (b: Uint8Array | string) => Buffer.from(b).toString("base64");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function startHost() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t5-host-")));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const storage = createStorage({ fs, path, root });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const baseUrl = `http://127.0.0.1:${port}`;
  const client = createClient({ baseUrl, password: PASSWORD });
  const session = await client.create({ name: "Clipboard" });
  return { root, baseUrl, client, session };
}

const raw = (baseUrl: string, route: string, init: RequestInit & { key?: string | null } = {}) => {
  const { key = PASSWORD, headers, ...rest } = init;
  const h = new Headers(headers);
  if (key !== null) h.set("x-shatter-key", key);
  return fetch(baseUrl + route, { ...rest, headers: h });
};
const post = (baseUrl: string, sessionId: string, body: unknown) =>
  raw(baseUrl, `/sessions/${encodeURIComponent(sessionId)}/clips`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const textBody = (over: Record<string, unknown> = {}) => ({ type: "text", origin: "other-app", name: "a line from Notepad", sourcePC: "pc-2", files: [{ name: "clip.txt", data: b64("a line from Notepad") }], ...over });
const mdBody = (text: string, over: Record<string, unknown> = {}) => ({ type: "markdown", origin: "claude-app", name: "Bracket review", sourcePC: "pc-2", files: [{ name: "clip.md", data: b64(text) }], ...over });
const imageBody = (over: Record<string, unknown> = {}) => ({ type: "image", origin: "chatgpt-app", name: "image.png", sourcePC: "pc-3", files: [{ name: "image.png", data: b64(PNG) }], ...over });
const fileBody = (over: Record<string, unknown> = {}) => ({ type: "file", origin: "other-app", name: "drawing.dxf", sourcePC: "pc-2", files: [{ name: "drawing.dxf", data: b64("0\nSECTION\n") }], ...over });

describe("T5 host: pinned copies of every type", () => {
  it("stores text, markdown, image and file clips with their origin and serves each file", async () => {
    const { baseUrl, client, session, root } = await startHost();
    const cases = [
      { body: textBody(), file: "clip.txt", type: /^text\/plain/, bytes: Buffer.from("a line from Notepad") },
      { body: mdBody("## Bracket review\n\nA 3 mm fillet."), file: "clip.md", type: /^text\/markdown/, bytes: Buffer.from("## Bracket review\n\nA 3 mm fillet.") },
      { body: imageBody(), file: "image.png", type: /^image\/png/, bytes: Buffer.from(PNG) },
      { body: fileBody(), file: "drawing.dxf", type: /^application\/octet-stream/, bytes: Buffer.from("0\nSECTION\n") },
      { body: textBody({ origin: "claude-code", name: "from the terminal" }), file: "clip.txt", type: /^text\/plain/, bytes: Buffer.from("a line from Notepad") },
    ];
    const ids: string[] = [];
    for (const c of cases) {
      const res = await post(baseUrl, session.id, c.body);
      expect(res.status, JSON.stringify(c.body).slice(0, 120)).toBe(201);
      const clip = ClipSchema.parse(await res.json());
      expect(clip).toMatchObject({ sessionId: session.id, type: c.body.type, origin: c.body.origin, name: c.body.name, sourcePC: c.body.sourcePC, scope: "communal", pullOnly: false, flagged: false, files: [{ name: c.file, size: c.bytes.length }] });
      ids.push(clip.id);
      const f = await raw(baseUrl, `/sessions/${session.id}/clips/${clip.id}/files/${encodeURIComponent(c.file)}`);
      expect(f.status).toBe(200);
      expect(f.headers.get("content-type")).toMatch(c.type);
      expect(Buffer.compare(Buffer.from(await f.arrayBuffer()), c.bytes)).toBe(0);
      expect(fs.existsSync(path.join(root, session.slug, "clips", `${clip.id}.json`))).toBe(true);
    }
    expect((await client.listClips(session.id)).map((c) => c.id)).toEqual(ids);
  });

  it("refuses wrong files for the new types with 400 and stores nothing", async () => {
    const { baseUrl, client, session } = await startHost();
    const bad = [
      textBody({ files: [{ name: "clip.md", data: b64("x") }] }),
      textBody({ files: [] }),
      textBody({ files: [{ name: "a.txt", data: b64("x") }, { name: "b.txt", data: b64("y") }] }),
      imageBody({ files: [{ name: "image.jpg", data: b64(PNG) }] }),
      imageBody({ files: [{ name: "image.png" }] }),
      fileBody({ files: [{ name: "../drawing.dxf", data: b64("x") }] }),
      fileBody({ files: [{ name: "sub\\drawing.dxf", data: b64("x") }] }),
      fileBody({ files: [{ name: ".env", data: b64("x") }] }),
      fileBody({ files: [{ name: "a.dxf", data: b64("x") }, { name: "b.dxf", data: b64("y") }] }),
      textBody({ origin: "frag" }),
      textBody({ type: "snipe" }),
    ];
    for (const body of bad) {
      const r = await post(baseUrl, session.id, body);
      expect(r.status, JSON.stringify(body).slice(0, 160)).toBe(400);
      await r.body?.cancel();
    }
    expect(await client.listClips(session.id)).toEqual([]);
  });

  it("a masked clip (flagged: true) or a text/markdown clip holding a secret is refused with 422", async () => {
    const { baseUrl, client, session, root } = await startHost();
    const got: { type: string }[] = [];
    const stop = await client.subscribe((e) => void got.push(e as never));
    cleanups.push(() => stop());
    const token = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";
    for (const body of [
      textBody({ flagged: true, files: [{ name: "clip.txt", data: b64("KEY=[masked]") }] }),
      mdBody("KEY=[masked]", { flagged: true }),
      textBody({ files: [{ name: "clip.txt", data: b64(`KEY=${token}`) }] }),
      mdBody(`# Keys\n\n${token}`),
    ]) {
      const r = await post(baseUrl, session.id, body);
      expect(r.status, JSON.stringify(body).slice(0, 160)).toBe(422);
      await r.body?.cancel();
    }
    await new Promise((r) => setTimeout(r, 300));
    expect(got.filter((e) => e.type === "clip-added")).toEqual([]);
    expect(await client.listClips(session.id)).toEqual([]);
    const dir = path.join(root, session.slug, "clips");
    expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toEqual([]);
  });
});

describe("T5 host: Unpin", () => {
  it("DELETE removes the clip and its files and pushes clip-removed within 2 s", async () => {
    const { baseUrl, client, session, root } = await startHost();
    const keep = await client.addClip(session.id, textBody({ name: "keep" }) as never);
    const gone = await client.addClip(session.id, imageBody() as never);
    const got: { type: string; id?: string; sessionId?: string }[] = [];
    const stop = await createClient({ baseUrl, password: PASSWORD }).subscribe((e) => void got.push(e as never));
    cleanups.push(() => stop());

    await client.removeClip(session.id, gone.id);
    await expect.poll(() => got.find((e) => e.type === "clip-removed"), { timeout: 2000 }).toEqual({ type: "clip-removed", id: gone.id, sessionId: session.id });
    expect((await client.listClips(session.id)).map((c) => c.id)).toEqual([keep.id]);
    const dir = path.join(root, session.slug, "clips");
    expect(fs.existsSync(path.join(dir, `${gone.id}.json`))).toBe(false);
    expect(fs.existsSync(path.join(dir, gone.id))).toBe(false);
    expect(fs.existsSync(path.join(dir, `${keep.id}.json`))).toBe(true);
    const f = await raw(baseUrl, `/sessions/${session.id}/clips/${gone.id}/files/image.png`);
    expect(f.status).toBe(404);
    await f.body?.cancel();
  });

  it("DELETE answers 404 for an unknown clip or session and 401 without the password", async () => {
    const { baseUrl, client, session } = await startHost();
    const c = await client.addClip(session.id, textBody() as never);
    for (const [route, key, status] of [
      [`/sessions/${session.id}/clips/no-such-clip`, PASSWORD, 404],
      [`/sessions/no-such-session/clips/${c.id}`, PASSWORD, 404],
      [`/sessions/${session.id}/clips/..%2F..%2Fsession`, PASSWORD, 404],
      [`/sessions/${session.id}/clips/${c.id}`, null, 401],
      [`/sessions/${session.id}/clips/${c.id}`, "wrong", 401],
    ] as const) {
      const r = await raw(baseUrl, route, { method: "DELETE", key });
      expect(r.status, `${route} ${key}`).toBe(status);
      await r.body?.cancel();
    }
    expect((await client.listClips(session.id)).map((x) => x.id)).toEqual([c.id]);
    const err = await client.removeClip(session.id, "no-such-clip").then(
      () => null,
      (x: unknown) => x,
    );
    expect(err).toBeInstanceOf(ShatterHttpError);
    expect((err as ShatterHttpError).status).toBe(404);
  });
});
