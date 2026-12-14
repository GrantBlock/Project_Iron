// @vitest-environment node
// T5 acceptance (Lydia, written before the code), success criteria 6 and 11 across "3 PCs" (RUN.md: three Shatter
// instances on this machine): the Shatter host (server + temp save location), PC 2 and PC 3 (Connected PC clients,
// each with its own local clip history). Real HTTP on 127.0.0.1, ephemeral port, real timers.
//   - Pin: a clip pinned on PC 2 is on the host and reaches PC 3 within 2 s.
//   - Peer pull (improvement 11): PC 3 lists PC 2's recent local clips for the session (previews only) and pulls one
//     within 2 s. The host relays both over PC 2's /events stream; PCs never open a port to each other (A, SPEC).
//   - A masked clip is never pinned or pulled (4xx), and never listed to other PCs.
//
// What the app must provide (besides capture.test.ts, history.test.ts and host/clips-t5.test.ts):
//   ClipPreview = { id, sessionId, type, origin, name, preview, sourcePC, createdAt, size, files }
//     a LocalClip (capture.test.ts) without text, scope, flagged and reasons: exactly these ten keys.
//   PeerRequest = { requestId: string; kind: "list"; sessionId: string }
//              | { requestId: string; kind: "pull"; sessionId: string; clipId: string }
//   PeerReply (the PC's answer, JSON) = { ok: true; clips: ClipPreview[] }                       to a "list"
//              | { ok: true; clip: ClipPreview; text: string | null; files: { name: string; data: string /* base64 */ }[] }  to a "pull"
//              | { ok: false; status: 404 | 422 }                                                  unknown clip / masked clip
//   `src/native/client/index.ts`
//     createClient({ baseUrl, password, pc?: string })   pc: this PC's node name. With pc, subscribe() opens
//                                                         /events?pc=<pc> (url-encoded) and the PC counts as connected.
//     subscribe(onEvent) also delivers { type: "peer-request"; request: PeerRequest } (only the requests for this PC)
//     peers(): Promise<string[]>                          GET /peers
//     peerClips(sessionId, pc): Promise<ClipPreview[]>    GET /sessions/:id/peers/:pc/clips
//     pull(sessionId, pc, clipId): Promise<{ clip: ClipPreview; text: string | null; files: { name: string; data: Uint8Array }[] }>
//                                                         GET /sessions/:id/peers/:pc/clips/:clipId (base64 decoded)
//     peerReply(requestId, reply: PeerReply): Promise<void>   POST /peer-replies/:requestId
//     Every one rejects with ShatterHttpError (its status) on a non-2xx answer.
//   `src/native/host/server.ts` (auth as every route: x-shatter-key, 401 first)
//     GET  /events?pc=<name>     name [A-Za-z0-9._-]{1,128} (else 400, also for an empty pc=); while the stream is open that PC is connected
//                                and gets "event: peer-request\ndata: <PeerRequest JSON>\n\n" for requests to it only
//                                (A: a newer stream for the same name takes over). /events without pc: as T2.
//     GET  /peers                → 200 string[]: the connected PCs' names, sorted, no duplicates
//     GET  /sessions/:id/peers/:pc/clips          → relays a "list" to pc → 200 ClipPreview[] (newest first)
//     GET  /sessions/:id/peers/:pc/clips/:clipId  → relays a "pull" to pc → 200 { clip, text, files (base64) }
//          both: 404 no such session, or pc not connected; the PC's { ok: false, status } as the status;
//                504 when the PC does not answer within 2 s (A)
//     POST /peer-replies/:requestId  JSON PeerReply → 204 | 400 not a PeerReply | 404 unknown or already answered
//          Bodies up to the 100 MB pin limit in base64 are accepted (as POST /clips in T4).
//   `src/native/clipboard/index.ts`
//     createPeerResponder(opts: { client: Pick<ShatterClient, "peerReply">; history: ClipHistory;
//                                 readFile: (path: string) => Promise<Uint8Array> }): (e: { type: string }) => void
//       Handles "peer-request" events (ignores every other event): "list" → { ok: true, clips: the previews of
//       history.list(sessionId) without the flagged ones }; "pull" → the clip with its text and file bytes (a file
//       clip's bytes from readFile(path)), { ok: false, status: 422 } for a flagged clip, { ok: false, status: 404 }
//       for an unknown clip or one of another session. Sends exactly one peerReply per request.
//     pinClip (history.test.ts) against the real client.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ClipSchema, type Clip } from "../clip";
import { ShatterHttpError, createClient } from "../client/index";
import { hashPassword } from "../host/access";
import { createHostServer } from "../host/server";
import { createStorage } from "../host/storage";
import { ClipRefusedError, createClipHistory, createPeerResponder, pinClip, type HistoryEntry, type LocalClip } from "./index";

const PASSWORD = "t5-three-pcs";
const rnd = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") =>
  Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join("");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7, 7]);
const PREVIEW_KEYS = ["createdAt", "files", "id", "name", "origin", "preview", "sessionId", "size", "sourcePC", "type"];

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

let seq = 0;
function local(sessionId: string, over: Partial<LocalClip> = {}, path: string | null = null): HistoryEntry {
  seq += 1;
  const text = over.text === undefined ? `## Reply ${seq}\n\nThe fillet is 3 mm.` : over.text;
  const data = over.type === "image" ? PNG : text === null ? null : new TextEncoder().encode(text);
  const size = over.size ?? (data ? data.length : 0);
  return {
    clip: {
      id: `local-${seq}`,
      sessionId,
      type: "markdown",
      origin: "claude-app",
      name: `Reply ${seq}`,
      preview: text ?? "",
      text,
      files: [{ name: "clip.md", size }],
      size,
      sourcePC: "pc-2",
      createdAt: new Date(Date.UTC(2026, 11, 11, 12, 0, seq)).toISOString(),
      scope: "local",
      flagged: false,
      reasons: [],
      ...over,
    },
    data,
    path,
  };
}
const previewOf = (c: LocalClip) => ({ id: c.id, sessionId: c.sessionId, type: c.type, origin: c.origin, name: c.name, preview: c.preview, sourcePC: c.sourcePC, createdAt: c.createdAt, size: c.size, files: c.files });

async function threePcs() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t5-host-")));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const storage = createStorage({ fs, path, root });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const baseUrl = `http://127.0.0.1:${port}`;

  // PC 2: its own history; answers peer requests through the host.
  const pc2 = createClient({ baseUrl, password: PASSWORD, pc: "pc-2" });
  const session = await pc2.create({ name: "Bracket redesign" });
  const other = await pc2.create({ name: "Packaging line" });
  const history2 = createClipHistory();
  const fileDir = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t5-pc2-")));
  cleanups.push(() => rmSync(fileDir, { recursive: true, force: true }));
  const readFile = async (p: string) => new Uint8Array(fs.readFileSync(p));
  const requests2: unknown[] = [];
  const respond = createPeerResponder({ client: pc2, history: history2, readFile });
  const stop2 = await pc2.subscribe((e) => {
    if ((e as { type: string }).type === "peer-request") requests2.push(e);
    respond(e as never);
  });
  let pc2Connected = true;
  const disconnect2 = () => {
    if (pc2Connected) stop2();
    pc2Connected = false;
  };
  cleanups.push(disconnect2);

  // PC 3: subscribed; records clip pushes and any peer request it is (wrongly) sent.
  const pc3 = createClient({ baseUrl, password: PASSWORD, pc: "pc-3" });
  const added3: { clip: Clip; at: number }[] = [];
  const requests3: unknown[] = [];
  const stop3 = await pc3.subscribe((e) => {
    const ev = e as { type: string; clip?: Clip };
    if (ev.type === "clip-added" && ev.clip) added3.push({ clip: ev.clip, at: Date.now() });
    if (ev.type === "peer-request") requests3.push(e);
  });
  cleanups.push(() => stop3());

  await expect.poll(() => pc3.peers(), { timeout: 2000 }).toEqual(["pc-2", "pc-3"]);
  return { root, baseUrl, session, other, pc2, pc3, history2, readFile, fileDir, added3, requests2, requests3, disconnect2 };
}

const raw = (baseUrl: string, route: string, init: RequestInit & { key?: string | null } = {}) => {
  const { key = PASSWORD, headers, ...rest } = init;
  const h = new Headers(headers);
  if (key !== null) h.set("x-shatter-key", key);
  return fetch(baseUrl + route, { ...rest, headers: h });
};
const rejection = <T>(p: Promise<T>) =>
  p.then(
    () => null,
    (x: unknown) => x,
  );

describe("T5 Pin across three PCs", () => {
  it("a clip pinned on PC 2 is on the host and reaches PC 3 within 2 s", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    const text = "## Bracket review\n\nThe bracket needs a **3 mm** fillet.";
    const e = local(pcs.session.id, { name: "Bracket review", text });
    pcs.history2.add(e);

    const t0 = Date.now();
    const pinned = await pinClip({ client: pcs.pc2, history: pcs.history2, readFile: pcs.readFile, clipId: e.clip.id });
    await expect.poll(() => pcs.added3.some((a) => a.clip.id === pinned.id), { timeout: 2000 }).toBe(true);
    const got = pcs.added3.find((a) => a.clip.id === pinned.id)!;
    expect(got.at - t0).toBeLessThan(2000);
    const clip = ClipSchema.parse(got.clip);
    expect(clip).toEqual(pinned);
    expect(clip).toMatchObject({ sessionId: pcs.session.id, type: "markdown", origin: "claude-app", name: "Bracket review", sourcePC: "pc-2", scope: "communal", pullOnly: false, flagged: false, files: [{ name: "clip.md", size: Buffer.byteLength(text) }] });

    // On the host's disk and readable from PC 3.
    expect(fs.readFileSync(path.join(pcs.root, pcs.session.slug, "clips", clip.id, "clip.md"), "utf8")).toBe(text);
    expect(Buffer.from(await pcs.pc3.clipFile(pcs.session.id, clip.id, "clip.md")).toString("utf8")).toBe(text);
    expect((await pcs.pc3.listClips(pcs.session.id)).map((c) => c.id)).toEqual([clip.id]);
  });

  it("an image and a copied file pin too", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    const img = local(pcs.session.id, { type: "image", origin: "chatgpt-app", name: "image.png", text: null, preview: "", files: [{ name: "image.png", size: PNG.length }] });
    const filePath = path.join(pcs.fileDir, "drawing.dxf");
    fs.writeFileSync(filePath, "0\nSECTION\n2\nHEADER\n");
    const file = local(pcs.session.id, { type: "file", origin: "other-app", name: "drawing.dxf", text: null, preview: "", files: [{ name: "drawing.dxf", size: fs.statSync(filePath).size }], size: 0 }, filePath);
    pcs.history2.add(img);
    pcs.history2.add(file);
    const a = await pinClip({ client: pcs.pc2, history: pcs.history2, readFile: pcs.readFile, clipId: img.clip.id });
    const b = await pinClip({ client: pcs.pc2, history: pcs.history2, readFile: pcs.readFile, clipId: file.clip.id });
    await expect.poll(() => pcs.added3.map((x) => x.clip.id).sort(), { timeout: 2000 }).toEqual([a.id, b.id].sort());
    expect(Buffer.compare(Buffer.from(await pcs.pc3.clipFile(pcs.session.id, a.id, "image.png")), Buffer.from(PNG))).toBe(0);
    expect(Buffer.from(await pcs.pc3.clipFile(pcs.session.id, b.id, "drawing.dxf")).toString("utf8")).toBe("0\nSECTION\n2\nHEADER\n");
  });

  it("a masked clip cannot be pinned: refused on PC 2, and 422 if sent anyway", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    const masked = local(pcs.session.id, { flagged: true, reasons: ["api-token"], text: "OPENAI_KEY=[masked]" });
    pcs.history2.add(masked);
    const err = await rejection(pinClip({ client: pcs.pc2, history: pcs.history2, readFile: pcs.readFile, clipId: masked.clip.id }));
    expect(err).toBeInstanceOf(ClipRefusedError);
    expect((err as ClipRefusedError).reason).toBe("flagged");

    const r = await raw(pcs.baseUrl, `/sessions/${pcs.session.id}/clips`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "markdown", origin: "claude-app", name: "Keys", sourcePC: "pc-2", flagged: true, files: [{ name: "clip.md", data: Buffer.from("OPENAI_KEY=[masked]").toString("base64") }] }),
    });
    expect(r.status).toBe(422);
    await r.body?.cancel();
    await new Promise((res) => setTimeout(res, 300));
    expect(pcs.added3).toEqual([]);
    expect(await pcs.pc3.listClips(pcs.session.id)).toEqual([]);
  });
});

describe("T5 peer pull across three PCs (relayed by the host)", () => {
  it("PC 3 sees PC 2's recent clips for the session as previews, newest first, without masked ones", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    const a = local(pcs.session.id, { origin: "claude-app" });
    const b = local(pcs.session.id, { type: "text", origin: "other-app", text: "plain words", name: "plain words", files: [{ name: "clip.txt", size: 11 }] });
    const masked = local(pcs.session.id, { flagged: true, reasons: ["api-token"], text: "KEY=[masked]" });
    const elsewhere = local(pcs.other.id);
    const c = local(pcs.session.id, { origin: "chatgpt-app", text: "x".repeat(500), preview: "x".repeat(200) });
    for (const e of [a, b, masked, elsewhere, c]) pcs.history2.add(e);

    const t0 = Date.now();
    const list = await pcs.pc3.peerClips(pcs.session.id, "pc-2");
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(list).toEqual([c, b, a].map((e) => previewOf(e.clip)));
    for (const p of list) expect(Object.keys(p).sort()).toEqual(PREVIEW_KEYS);
    expect(JSON.stringify(list)).not.toContain("x".repeat(201));

    // Raw route: the same JSON.
    const r = await raw(pcs.baseUrl, `/sessions/${pcs.session.id}/peers/pc-2/clips`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(list);

    // The host asked PC 2 only; PC 3 got no peer request.
    expect(pcs.requests2.length).toBeGreaterThanOrEqual(2);
    expect(pcs.requests2[0]).toEqual({ type: "peer-request", request: { requestId: expect.any(String), kind: "list", sessionId: pcs.session.id } });
    expect(pcs.requests3).toEqual([]);
  });

  it("PC 3 pulls one of PC 2's clips within 2 s: text, image and file", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    const text = "## Run notes\n\n- 3 mm fillet\n- 25 mm spacing";
    const md = local(pcs.session.id, { name: "Run notes", text });
    const img = local(pcs.session.id, { type: "image", origin: "other-app", name: "image.png", text: null, preview: "", files: [{ name: "image.png", size: PNG.length }] });
    const filePath = path.join(pcs.fileDir, "spec sheet.pdf");
    fs.writeFileSync(filePath, Buffer.from("%PDF-1.7 example"));
    const file = local(pcs.session.id, { type: "file", origin: "other-app", name: "spec sheet.pdf", text: null, preview: "", files: [{ name: "spec sheet.pdf", size: 16 }], size: 0 }, filePath);
    for (const e of [md, img, file]) pcs.history2.add(e);

    let t0 = Date.now();
    const got = await pcs.pc3.pull(pcs.session.id, "pc-2", md.clip.id);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(got.clip).toEqual(previewOf(md.clip));
    expect(got.text).toBe(text);
    expect(got.files.map((f) => [f.name, Buffer.from(f.data).toString("utf8")])).toEqual([["clip.md", text]]);

    t0 = Date.now();
    const gi = await pcs.pc3.pull(pcs.session.id, "pc-2", img.clip.id);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(gi.text).toBeNull();
    expect(gi.files).toHaveLength(1);
    expect(gi.files[0].name).toBe("image.png");
    expect(Buffer.compare(Buffer.from(gi.files[0].data), Buffer.from(PNG))).toBe(0);

    const gf = await pcs.pc3.pull(pcs.session.id, "pc-2", file.clip.id);
    expect(gf.files.map((f) => [f.name, Buffer.from(f.data).toString("utf8")])).toEqual([["spec sheet.pdf", "%PDF-1.7 example"]]);

    // Raw route: base64 on the wire.
    const r = await raw(pcs.baseUrl, `/sessions/${pcs.session.id}/peers/pc-2/clips/${md.clip.id}`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ clip: previewOf(md.clip), text, files: [{ name: "clip.md", data: Buffer.from(text).toString("base64") }] });

    // Pulling copies nothing to the host.
    expect(await pcs.pc3.listClips(pcs.session.id)).toEqual([]);
  });

  it("a masked clip cannot be pulled (422); unknown clips, other sessions and unknown PCs are 404", { timeout: 15_000 }, async () => {
    const pcs = await threePcs();
    const secret = "sk-" + "proj-" + rnd(40);
    const masked = local(pcs.session.id, { flagged: true, reasons: ["api-token"], text: "KEY=[masked]" });
    const elsewhere = local(pcs.other.id);
    pcs.history2.add(masked);
    pcs.history2.add(elsewhere);

    for (const [sessionId, pc, clipId, status] of [
      [pcs.session.id, "pc-2", masked.clip.id, 422],
      [pcs.session.id, "pc-2", "no-such-clip", 404],
      [pcs.session.id, "pc-2", elsewhere.clip.id, 404],
      [pcs.session.id, "pc-9", masked.clip.id, 404],
      ["no-such-session", "pc-2", masked.clip.id, 404],
    ] as const) {
      const err = await rejection(pcs.pc3.pull(sessionId, pc, clipId));
      expect(err, `${sessionId} ${pc} ${clipId}`).toBeInstanceOf(ShatterHttpError);
      expect((err as ShatterHttpError).status, `${sessionId} ${pc} ${clipId}`).toBe(status);
      const r = await raw(pcs.baseUrl, `/sessions/${encodeURIComponent(sessionId)}/peers/${pc}/clips/${encodeURIComponent(clipId)}`);
      expect(r.status).toBe(status);
      const body = await r.text();
      expect(body).not.toContain("[masked]");
      expect(body).not.toContain(secret);
    }
    for (const [sessionId, pc] of [
      [pcs.session.id, "pc-9"],
      ["no-such-session", "pc-2"],
    ] as const) {
      const err = await rejection(pcs.pc3.peerClips(sessionId, pc));
      expect((err as ShatterHttpError).status, `${sessionId} ${pc}`).toBe(404);
    }
  });

  it("once PC 2 disconnects it is no longer listed and its clips answer 404", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    const e = local(pcs.session.id);
    pcs.history2.add(e);
    expect((await pcs.pc3.peerClips(pcs.session.id, "pc-2")).map((p) => p.id)).toEqual([e.clip.id]);
    pcs.disconnect2();
    await expect.poll(() => pcs.pc3.peers(), { timeout: 2000 }).toEqual(["pc-3"]);
    expect(((await rejection(pcs.pc3.peerClips(pcs.session.id, "pc-2"))) as ShatterHttpError).status).toBe(404);
    expect(((await rejection(pcs.pc3.pull(pcs.session.id, "pc-2", e.clip.id))) as ShatterHttpError).status).toBe(404);
  });

  it("a PC that never answers gives 504 within 5 s; a reply to an unknown request is 404", { timeout: 15_000 }, async () => {
    const pcs = await threePcs();
    // A PC stream that never replies.
    const silent = await raw(pcs.baseUrl, "/events?pc=pc-silent");
    expect(silent.status).toBe(200);
    const reader = silent.body!.getReader();
    cleanups.push(() => reader.cancel().then(() => undefined, () => undefined));
    await expect.poll(() => pcs.pc3.peers(), { timeout: 2000 }).toEqual(["pc-2", "pc-3", "pc-silent"]);
    const t0 = Date.now();
    const err = await rejection(pcs.pc3.peerClips(pcs.session.id, "pc-silent"));
    expect((err as ShatterHttpError).status).toBe(504);
    expect(Date.now() - t0).toBeLessThan(5000);

    const r = await raw(pcs.baseUrl, "/peer-replies/no-such-request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true, clips: [] }) });
    expect(r.status).toBe(404);
    await r.body?.cancel();
  });

  it("the new routes need the access password (401) and /events?pc checks the name (400)", { timeout: 10_000 }, async () => {
    const pcs = await threePcs();
    for (const key of [null, "", "wrong"]) {
      for (const [route, method] of [
        ["/peers", "GET"],
        [`/sessions/${pcs.session.id}/peers/pc-2/clips`, "GET"],
        [`/sessions/${pcs.session.id}/peers/pc-2/clips/x`, "GET"],
        ["/peer-replies/x", "POST"],
        ["/events?pc=pc-4", "GET"],
      ] as const) {
        const r = await raw(pcs.baseUrl, route, { method, key, ...(method === "POST" ? { headers: { "content-type": "application/json" }, body: "{}" } : {}) });
        expect(r.status, `${method} ${route} ${key}`).toBe(401);
        await r.body?.cancel();
      }
    }
    for (const bad of ["", "a%2Fb", "x".repeat(129), "with%20space"]) {
      const r = await raw(pcs.baseUrl, `/events?pc=${bad}`);
      expect(r.status, bad).toBe(400);
      await r.body?.cancel();
    }
    expect(await pcs.pc3.peers()).toEqual(["pc-2", "pc-3"]);
  });
});
