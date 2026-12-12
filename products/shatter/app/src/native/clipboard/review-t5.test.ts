// @vitest-environment node
// T5 review round 1 (Hrongar, Farengar's fix list): pull size limit, the longer pull timeout, only the asked PC may
// answer, pulled files count toward storage and are deleted on eviction, cheap clipboard polls, safe base names.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PEER_PULL_TIMEOUT_MS, PEER_TIMEOUT_MS, type Clip, type PeerRequest } from "../clip";
import { ShatterHttpError, createClient } from "../client/index";
import { createClipboardReader, type ElectronClipboardLike } from "../adapters/clipboard";
import { hashPassword } from "../host/access";
import { createHostServer } from "../host/server";
import { createStorage } from "../host/storage";
import { baseName, createClipHistory, peerAnswerer, PIN_LIMIT, type HistoryEntry } from "./index";
import { PULLED_FOLDER, createClipboardService } from "./service";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const tmp = (prefix: string) => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

const fileEntry = (size: number, p = "/data/big.iso"): HistoryEntry => ({
  clip: { id: "f1", sessionId: "s", type: "file", origin: "other-app", name: "big.iso", preview: "", text: null, files: [{ name: "big.iso", size }], size: 0, sourcePC: "pc-2", createdAt: new Date().toISOString(), scope: "local", flagged: false, reasons: [] },
  data: null,
  path: p,
});

describe("T5 review: pull size limit (1)", () => {
  it("a file over 100 MB is refused with 413 before it is read; on-disk growth counts too", async () => {
    const reads: string[] = [];
    const readFile = async (p: string) => (reads.push(p), new Uint8Array(1));
    const h = createClipHistory();
    h.add(fileEntry(PIN_LIMIT + 1));
    expect(await peerAnswerer({ history: h, readFile })({ requestId: "r", kind: "pull", sessionId: "s", clipId: "f1" })).toEqual({ ok: false, status: 413 });
    const h2 = createClipHistory();
    h2.add(fileEntry(10));
    expect(await peerAnswerer({ history: h2, readFile, fileSize: () => PIN_LIMIT + 1 })({ requestId: "r", kind: "pull", sessionId: "s", clipId: "f1" })).toEqual({ ok: false, status: 413 });
    expect(reads).toEqual([]);
    expect((await peerAnswerer({ history: h2, readFile, fileSize: () => 10 })({ requestId: "r", kind: "pull", sessionId: "s", clipId: "f1" })).ok).toBe(true);
  });
});

async function hostWithPc2() {
  const root = tmp("shatter-t5r-host-");
  const storage = createStorage({ fs, path, root });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword("pw", crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  const baseUrl = `http://127.0.0.1:${port}`;
  const pc2 = createClient({ baseUrl, password: "pw", pc: "pc-2" });
  const pc3 = createClient({ baseUrl, password: "pw", pc: "pc-3" });
  const session = await pc2.create({ name: "S" });
  const requests: PeerRequest[] = [];
  const stop = await pc2.subscribe((e) => {
    if (e.type === "peer-request") requests.push(e.request);
  });
  cleanups.push(stop);
  await expect.poll(() => pc3.peers(), { timeout: 2000 }).toEqual(["pc-2"]);
  return { baseUrl, pc2, pc3, session, requests };
}

describe("T5 review: the host's peer relay (2, 7)", () => {
  it("a pull waits longer than a list: a late answer to a pull still arrives", { timeout: 15_000 }, async () => {
    expect(PEER_PULL_TIMEOUT_MS).toBeGreaterThan(PEER_TIMEOUT_MS * 10);
    const { pc2, pc3, session, requests } = await hostWithPc2();
    const pulling = pc3.pull(session.id, "pc-2", "c1");
    await expect.poll(() => requests.length).toBe(1);
    await new Promise((r) => setTimeout(r, PEER_TIMEOUT_MS + 500));
    const preview = { id: "c1", sessionId: session.id, type: "text" as const, origin: "other-app" as const, name: "late", preview: "late", sourcePC: "pc-2", createdAt: new Date().toISOString(), size: 4, files: [{ name: "clip.txt", size: 4 }] };
    await pc2.peerReply(requests[0].requestId, { ok: true, clip: preview, text: "late", files: [{ name: "clip.txt", data: Buffer.from("late").toString("base64") }] });
    expect((await pulling).text).toBe("late");
  });

  it("a 413 from the PC is passed on", async () => {
    const { pc2, pc3, session, requests } = await hostWithPc2();
    const pulling = pc3.pull(session.id, "pc-2", "big").then(() => null, (e: unknown) => e);
    await expect.poll(() => requests.length).toBe(1);
    await pc2.peerReply(requests[0].requestId, { ok: false, status: 413 });
    expect(((await pulling) as ShatterHttpError).status).toBe(413);
  });

  it("only the PC that was asked may answer", async () => {
    const { baseUrl, pc2, pc3, session, requests } = await hostWithPc2();
    const listing = pc3.peerClips(session.id, "pc-2");
    await expect.poll(() => requests.length).toBe(1);
    const id = requests[0].requestId;
    const other = await pc3.peerReply(id, { ok: true, clips: [] }).then(() => null, (e: unknown) => e);
    expect((other as ShatterHttpError).status).toBe(403);
    const anon = await fetch(`${baseUrl}/peer-replies/${id}`, { method: "POST", headers: { "x-shatter-key": "pw", "content-type": "application/json" }, body: JSON.stringify({ ok: true, clips: [] }) });
    expect(anon.status).toBe(403);
    await anon.body?.cancel();
    await pc2.peerReply(id, { ok: true, clips: [] });
    expect(await listing).toEqual([]);
  });
});

describe("T5 review: pulled files (3) and the pinned set (5)", () => {
  it("count toward the storage limit and are deleted when the copy drops", async () => {
    const dir = tmp("shatter-t5r-svc-");
    const bytes = new Uint8Array(600 * 1024);
    const svc = createClipboardService({
      clipboard: { read: () => ({ text: "", html: "", image: null, files: [] }) },
      foreground: { current: () => null },
      privacy: { isPrivate: () => false },
      timers: { setInterval: () => 1, clearInterval: () => undefined },
      fs,
      path,
      userData: () => dir,
      tempDir: () => dir,
      clips: {
        add: async (sid) => ({ id: "h", sessionId: sid }) as Clip,
        list: async () => [],
        remove: async () => undefined,
        file: async () => new Uint8Array(),
        peers: async () => [],
        peerClips: async () => [],
        pull: async (sessionId, pc, clipId) => ({
          clip: { id: clipId, sessionId, type: "file", origin: "other-app", name: "..", preview: "", sourcePC: pc, createdAt: new Date().toISOString(), size: 0, files: [{ name: "a.bin", size: bytes.length }] },
          text: null,
          files: [{ name: "..", data: bytes }],
        }),
      },
      sourcePC: () => "pc-2",
    });
    svc.setLimits({ clipCount: 10, storageLimitMB: 1 });
    const a = await svc.pull("s", "pc-3", "x1");
    expect(a.size).toBe(bytes.length);
    expect(svc.history.bytes()).toBe(bytes.length);
    const fileA = svc.history.get(a.id)!.path!;
    expect(path.basename(fileA)).toBe("file");
    expect(fs.existsSync(fileA)).toBe(true);
    await svc.pin(a.id);
    // A second pull goes over 1 MB: the first drops, its file and folder go, and it leaves the pinned set.
    const b = await svc.pull("s", "pc-3", "x2");
    expect(svc.history.get(a.id)).toBeNull();
    expect(fs.existsSync(path.dirname(fileA))).toBe(false);
    expect(fs.readdirSync(path.join(dir, PULLED_FOLDER))).toEqual([b.id]);
    expect(svc.copies("s").map((c) => c.id)).toEqual([b.id]);
  });
});

describe("T5 review: cheap polls (4) and base names (6)", () => {
  it("the PNG is encoded only when the image changed", () => {
    let pngs = 0;
    let size = { width: 10, height: 10 };
    let pixels = new Uint8Array(400).fill(1);
    const cb: ElectronClipboardLike = {
      readText: () => "",
      readHTML: () => "",
      availableFormats: () => ["image/png"],
      readBuffer: () => new Uint8Array(),
      readImage: () => ({ isEmpty: () => false, getSize: () => size, toBitmap: () => pixels, toPNG: () => (pngs++, new Uint8Array([pngs])) }),
    };
    const r = createClipboardReader({ clipboard: cb, platform: "linux", statSize: () => null });
    const first = r.read().image;
    expect(r.read().image).toBe(first);
    expect(r.read().image).toBe(first);
    expect(pngs).toBe(1);
    size = { width: 20, height: 10 };
    r.read();
    expect(pngs).toBe(2);
    pixels = new Uint8Array(400).fill(7);
    r.read();
    expect(pngs).toBe(3);
  });

  it('"." and ".." are never a base name', () => {
    expect(baseName("..")).toBe("file");
    expect(baseName("C:\\\\work\\\\.")).toBe("file");
    expect(baseName("")).toBe("file");
    expect(baseName("/a/b/drawing.dxf")).toBe("drawing.dxf");
  });
});
