// SPDX-License-Identifier: AGPL-3.0-only
// T2: the fake Netting core (SPEC "Netting core", test/CONTRACT-TESTS.md part 3). Node http on 127.0.0.1, everything in
// memory, synthetic seed (./seed.ts). Every endpoint of the SPEC table: devices, fs (list, stat, file GET with Range, PUT
// with ifVersion -> 409, mkdir, move, copy, trash, restore, delete from trash), search, pins, peer pull, quota and the
// SSE stream /v1/events; T7 peer/clips and the test hooks /v1/test/peer-clips. Test controls: stop(), start() (same port, same data), setOnline(deviceId, online).
// Test code only: the Electron main process loads it only unpackaged with JOLT_FAKES=1 (src/native/shell.ts).
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  ClipSchema,
  CopyRequestSchema,
  FsTrashRequestSchema,
  MkdirRequestSchema,
  MoveRequestSchema,
  PeerPullRequestSchema,
  PinRequestSchema,
  RestoreRequestSchema,
  SharedPathSchema,
  type Clip,
  type Device,
  type Item,
  type PinnedClip,
} from "../../src/contract";
import { HttpError, Router, SseHub, badRequest, check, forbidden, notFound, readBody, readJson, sendBytes, sendRange, serve, type Ctx } from "./http";
import { MASKED_PEER_CLIP, PEER_CLIP, SEED_DEVICES, SEED_FILES, SEED_PEER_FILES, SEED_TIME, THIS_DEVICE_ID, mimeOf } from "./seed";

export interface FakeCoreOptions {
  /** 0 or omitted: a free port. */
  port?: number;
  /** T9: false starts with no pins (the Electron app's in-process fakes, test/fakes/index.ts); default true: one seed pin. */
  seedPin?: boolean;
}

export interface FakeCore {
  readonly url: string;
  readonly port: number;
  stop(): Promise<void>;
  start(): Promise<void>;
  setOnline(deviceId: string, online: boolean): void;
  /** A clean text clip of an online device other than the Agent's (pc-1), known to peer/pull. */
  readonly peerClip: Clip;
  /** A masked stub of an online device, known to peer/pull (which refuses it). */
  readonly maskedPeerClip: Clip;
}

interface Node {
  item: Item;
  data?: Uint8Array;
}

const LIMIT_BYTES = 2 * 1024 ** 4;
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
const under = (p: string, dir: string) => p === dir || p.startsWith(dir === "/" ? "/" : dir + "/");
const isBlocked = (c: Clip) => c.filter.status !== "clean";

export async function start(opts: FakeCoreOptions = {}): Promise<FakeCore> {
  let seq = 0;
  const id = (prefix: string) => `${prefix}-${(++seq).toString(36)}`;
  const now = () => new Date().toISOString();

  const devices = new Map<string, Device>(SEED_DEVICES.map((d) => [d.id, { ...d }]));
  const nodes = new Map<string, Node>();
  const trash = new Map<string, { path: string; nodes: Node[] }>();
  const pins = new Map<string, PinnedClip>();
  const pinBlobs = new Map<string, Uint8Array>();
  const peerClips = new Map<string, Clip>([PEER_CLIP, MASKED_PEER_CLIP].map((c) => [c.id, c]));
  const events = new SseHub();

  const folderItem = (path: string, device = THIS_DEVICE_ID, at = now()): Item => ({
    id: id("item"),
    scope: "shared",
    name: nameOf(path),
    kind: "folder",
    mime: "inode/directory",
    size: 0,
    sha256: "",
    path,
    sourceDevice: device,
    sourceApp: "jolt",
    createdAt: at,
    modifiedAt: at,
    trashed: false,
    tags: [],
    format: "plain",
  });
  const fileItem = (path: string, data: Uint8Array, device: string, app: Item["sourceApp"], at = now()): Item => ({
    id: id("item"),
    scope: "shared",
    name: nameOf(path),
    kind: "file",
    mime: mimeOf(path),
    size: data.byteLength,
    sha256: sha(data),
    path,
    sourceDevice: device,
    sourceApp: app,
    createdAt: at,
    modifiedAt: at,
    version: 1,
    trashed: false,
    tags: [],
    format: path.toLowerCase().endsWith(".jolt") ? "jolt" : "plain",
  });

  // Seed: the folders of every file, then the files.
  for (const f of SEED_FILES) {
    const parts = f.path.split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const p = "/" + parts.slice(0, i).join("/");
      if (!nodes.has(p)) nodes.set(p, { item: folderItem(p, f.device, SEED_TIME) });
    }
    const data = new TextEncoder().encode(f.text);
    nodes.set(f.path, { item: fileItem(f.path, data, f.device, f.app, SEED_TIME), data });
  }
  const seedPin: PinnedClip = {
    id: "pin-seed-1",
    clipId: "clip-seed-1",
    type: "text",
    content: "Jolt flame #E25822",
    sourceDevice: "dev-1",
    sourceApp: "jolt",
    capturedAt: SEED_TIME,
    pinnedBy: "dev-1",
    pinnedAt: SEED_TIME,
  };
  if (opts.seedPin !== false) pins.set(seedPin.id, seedPin);

  // T4: the other PCs' folders (peer/list, peer/file). The fake keeps its seed as each device's last-known tree, so an offline
  // device answers the same names with `stale: true`.
  const peerTrees = new Map<string, Map<string, Node>>();
  for (const f of SEED_PEER_FILES) {
    let tree = peerTrees.get(f.device);
    if (!tree) peerTrees.set(f.device, (tree = new Map()));
    const parts = f.path.split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const p = "/" + parts.slice(0, i).join("/");
      if (!tree.has(p)) tree.set(p, { item: { ...folderItem(p, f.device, SEED_TIME), scope: "local" } });
    }
    const data = new TextEncoder().encode(f.text);
    const item = fileItem(f.path, data, f.device, "other-app", SEED_TIME);
    delete item.version;
    tree.set(f.path, { item: { ...item, scope: "local" }, data });
  }
  const peerParams = (ctx: Ctx): { device: Device; tree: Map<string, Node>; path: string } => {
    const deviceId = ctx.url.searchParams.get("device");
    const path = ctx.url.searchParams.get("path");
    if (deviceId === null || deviceId === "") throw badRequest("device is required.");
    if (path === null) throw badRequest("path is required.");
    const checked = check(SharedPathSchema, path);
    const device = devices.get(deviceId);
    const tree = peerTrees.get(deviceId);
    if (!device || !tree || deviceId === THIS_DEVICE_ID) throw notFound(`${deviceId} is not another PC of this tailnet.`);
    return { device, tree, path: checked };
  };

  /** T7: a pin added or removed for a clip core knows as another PC's: that device's peer list changed. */
  const peerChanged = (clipId: string) => {
    const c = peerClips.get(clipId);
    if (c) events.emit({ type: "peer.clips.changed", deviceId: c.deviceId });
  };
  const changed = (path: string) => events.emit({ type: "fs.changed", path });
  const pathParam = (ctx: Ctx): string => {
    const p = ctx.url.searchParams.get("path");
    if (p === null) throw badRequest("path is required.");
    return check(SharedPathSchema, p);
  };
  const live = (path: string): Node => {
    const n = nodes.get(path);
    if (!n) throw notFound(`${path} is not in Shared.`);
    return n;
  };
  const needFolder = (path: string) => {
    if (path === "/") return;
    const n = nodes.get(path);
    if (!n) throw notFound(`The folder ${path} is not in Shared.`);
    if (n.item.kind !== "folder") throw badRequest(`${path} is a file, not a folder.`);
  };
  const free = (path: string) => {
    if (path === "/" || nodes.has(path)) throw new HttpError(409, "exists", `${path} already exists.`);
  };
  /** Every node at `path` or below it, the top one first. */
  const subtree = (path: string): [string, Node][] =>
    [...nodes.entries()].filter(([p]) => under(p, path)).sort(([a], [b]) => a.length - b.length);

  const router = new Router()
    .add("GET", "/v1/devices", () => ({ devices: [...devices.values()] }))
    .add("GET", "/v1/fs/list", (ctx) => {
      const path = pathParam(ctx);
      needFolder(path);
      const items = [...nodes.entries()]
        .filter(([p]) => p !== path && parentOf(p) === path)
        .map(([, n]) => n.item)
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
      return { path, items };
    })
    .add("GET", "/v1/fs/stat", (ctx) => live(pathParam(ctx)).item)
    .add("GET", "/v1/fs/file", (ctx) => {
      const n = live(pathParam(ctx));
      if (n.item.kind !== "file") throw badRequest(`${n.item.path} is a folder.`);
      sendRange(ctx, n.data ?? new Uint8Array(), n.item.mime);
    })
    .add("PUT", "/v1/fs/file", async (ctx) => {
      const path = pathParam(ctx);
      const raw = ctx.url.searchParams.get("ifVersion");
      if (raw !== null && !/^\d+$/.test(raw)) throw badRequest("ifVersion must be an integer.");
      const data = new Uint8Array(await readBody(ctx.req));
      const existing = nodes.get(path);
      if (existing?.item.kind === "folder") throw badRequest(`${path} is a folder.`);
      if (raw !== null && Number(raw) !== (existing?.item.version ?? 0)) {
        if (!existing) throw notFound(`${path} is not in Shared, so there is no version ${raw}.`);
        throw new HttpError(409, "conflict", `${path} changed since version ${raw}: it is at version ${existing.item.version}.`, { current: existing.item });
      }
      needFolder(parentOf(path));
      let item: Item;
      if (existing) {
        item = { ...existing.item, size: data.byteLength, sha256: sha(data), modifiedAt: now(), version: (existing.item.version ?? 0) + 1 };
      } else {
        item = fileItem(path, data, THIS_DEVICE_ID, "jolt");
      }
      nodes.set(path, { item, data });
      changed(path);
      return item;
    })
    .add("POST", "/v1/fs/mkdir", async (ctx) => {
      const { path } = await readJson(ctx, MkdirRequestSchema);
      const existing = nodes.get(path);
      if (existing) {
        if (existing.item.kind === "folder") return existing.item;
        throw new HttpError(409, "exists", `${path} is a file.`);
      }
      needFolder(parentOf(path));
      const item = folderItem(path);
      nodes.set(path, { item });
      changed(path);
      return item;
    })
    .add("POST", "/v1/fs/move", async (ctx) => {
      const { from, to } = await readJson(ctx, MoveRequestSchema);
      live(from);
      if (under(to, from)) throw badRequest("A folder cannot move into itself.");
      free(to);
      needFolder(parentOf(to));
      const at = now();
      for (const [p, n] of subtree(from)) {
        nodes.delete(p);
        const np = to + p.slice(from.length);
        nodes.set(np, { ...n, item: { ...n.item, path: np, name: nameOf(np), modifiedAt: p === from ? at : n.item.modifiedAt } });
      }
      changed(from);
      changed(to);
      return nodes.get(to)!.item;
    })
    .add("POST", "/v1/fs/copy", async (ctx) => {
      const { from, to } = await readJson(ctx, CopyRequestSchema);
      live(from);
      if (under(to, from)) throw badRequest("A folder cannot be copied into itself.");
      free(to);
      needFolder(parentOf(to));
      const at = now();
      for (const [p, n] of subtree(from)) {
        const np = to + p.slice(from.length);
        const item: Item = { ...n.item, id: id("item"), path: np, name: nameOf(np), createdAt: at, modifiedAt: at, tags: [...n.item.tags] };
        if (item.kind === "file") item.version = 1;
        nodes.set(np, { item, data: n.data });
      }
      changed(to);
      return nodes.get(to)!.item;
    })
    .add("POST", "/v1/fs/trash", async (ctx) => {
      const { path } = await readJson(ctx, FsTrashRequestSchema);
      live(path);
      const moved = subtree(path).map(([p, n]) => {
        nodes.delete(p);
        return { ...n, item: { ...n.item, trashed: true } };
      });
      const tid = id("trash");
      trash.set(tid, { path, nodes: moved });
      changed(path);
      return { id: tid, item: moved[0]!.item };
    })
    .add("POST", "/v1/fs/restore", async (ctx) => {
      const { id: tid } = await readJson(ctx, RestoreRequestSchema);
      const t = trash.get(tid);
      if (!t) throw notFound(`Nothing in the trash has the id ${tid}.`);
      free(t.path);
      needFolder(parentOf(t.path));
      trash.delete(tid);
      for (const n of t.nodes) nodes.set(n.item.path, { ...n, item: { ...n.item, trashed: false } });
      changed(t.path);
      return nodes.get(t.path)!.item;
    })
    .add("DELETE", "/v1/fs/trash/:id", (ctx) => {
      if (!trash.delete(ctx.params.id!)) throw notFound(`Nothing in the trash has the id ${ctx.params.id}.`);
      return { ok: true };
    })
    .add("GET", "/v1/fs/search", (ctx) => {
      const q = ctx.url.searchParams.get("q");
      if (q === null || q === "") throw badRequest("q is required.");
      const needle = q.toLowerCase();
      return { q, items: [...nodes.values()].map((n) => n.item).filter((i) => i.name.toLowerCase().includes(needle)) };
    })
    .add("GET", "/v1/pins", () => ({ pins: [...pins.values()] }))
    .add("POST", "/v1/pins", async (ctx) => {
      const body = await readJson(ctx, PinRequestSchema);
      const clip = body.clip;
      // A masked or blocked clip can never be pinned (SPEC "Security"); checked before anything else is looked at.
      if (isBlocked(clip)) throw forbidden("A masked or blocked clip can never be pinned.", "clip_refused");
      const pin: PinnedClip = {
        id: id("pin"),
        clipId: clip.id,
        type: clip.type,
        sourceDevice: clip.deviceId,
        sourceApp: clip.sourceApp,
        capturedAt: clip.capturedAt,
        pinnedBy: body.pinnedBy,
        pinnedAt: now(),
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.sessionRef !== undefined ? { sessionRef: body.sessionRef } : {}),
      };
      if (clip.type === "text" || clip.type === "markdown") {
        if (clip.content === undefined) throw badRequest("clip.content is required for a text or markdown clip.");
        pin.content = clip.content;
      } else {
        pin.blobRef = id("pinblob");
        if (body.blobBase64 !== undefined) pinBlobs.set(pin.id, new Uint8Array(Buffer.from(body.blobBase64, "base64")));
      }
      pins.set(pin.id, pin);
      events.emit({ type: "pin.added", pin });
      peerChanged(pin.clipId);
      return pin;
    })
    .add("DELETE", "/v1/pins/:id", (ctx) => {
      const pid = ctx.params.id!;
      const had = pins.get(pid);
      if (!had || !pins.delete(pid)) throw notFound(`No pin has the id ${pid}.`);
      pinBlobs.delete(pid);
      events.emit({ type: "pin.removed", id: pid });
      peerChanged(had.clipId);
      return { ok: true };
    })
    .add("GET", "/v1/pins/:id/blob", (ctx) => {
      const pid = ctx.params.id!;
      if (!pins.has(pid)) throw notFound(`No pin has the id ${pid}.`);
      const blob = pinBlobs.get(pid);
      if (!blob) throw notFound(`The pin ${pid} has no blob.`);
      sendBytes(ctx, 200, blob);
    })
    .add("POST", "/v1/peer/pull", async (ctx) => {
      const { deviceId, clipId } = await readJson(ctx, PeerPullRequestSchema);
      const clip = peerClips.get(clipId);
      const device = devices.get(deviceId);
      if (!clip || !device || clip.deviceId !== deviceId) throw notFound(`${deviceId} has no clip ${clipId}.`);
      if (isBlocked(clip)) throw forbidden("A masked or blocked clip is never pulled.", "clip_refused");
      if (!device.online) throw new HttpError(409, "device_offline", `${device.name} is offline.`);
      return { clip: check(ClipSchema, clip) };
    })
    // T7 (Draft, A): the clean, unpinned clips of another PC, metadata only (test/T7-CONTRACT.md section 4).
    .add("GET", "/v1/peer/clips", (ctx) => {
      for (const k of ctx.url.searchParams.keys()) if (k !== "device") throw badRequest(`Unknown query parameter ${k}.`);
      const deviceId = ctx.url.searchParams.get("device");
      if (deviceId === null || deviceId === "") throw badRequest("device is required.");
      const device = devices.get(deviceId);
      if (!device) throw notFound(`${deviceId} is not a PC of this tailnet.`);
      const pinned = new Set([...pins.values()].map((p) => p.clipId));
      const list = [...peerClips.values()]
        .filter((c) => c.deviceId === deviceId && !isBlocked(c) && !pinned.has(c.id))
        .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))
        .map((c) => {
          const meta: Clip = { id: c.id, deviceId: c.deviceId, sourceApp: c.sourceApp, capturedAt: c.capturedAt, type: c.type, preview: "", size: c.size, sha256: c.sha256, filter: { status: "clean" } };
          return meta;
        });
      return device.online ? { device: deviceId, clips: list } : { device: deviceId, clips: list, stale: true, lastSeen: device.lastSeen };
    })
    // T7 test hooks (no auth, loopback, A): another PC's clip joins or leaves the map peer/pull reads.
    .add("POST", "/v1/test/peer-clips", async (ctx) => {
      const { clip } = await readJson(ctx, z.object({ clip: ClipSchema }));
      if (clip.deviceId === THIS_DEVICE_ID || !devices.has(clip.deviceId)) throw badRequest("clip.deviceId must be another seeded PC.");
      peerClips.set(clip.id, clip);
      events.emit({ type: "peer.clips.changed", deviceId: clip.deviceId });
      return { ok: true };
    })
    .add("DELETE", "/v1/test/peer-clips/:id", (ctx) => {
      const c = peerClips.get(ctx.params.id!);
      if (!c) throw notFound(`No peer clip has the id ${ctx.params.id}.`);
      peerClips.delete(c.id);
      events.emit({ type: "peer.clips.changed", deviceId: c.deviceId });
      return { ok: true };
    })
    .add("GET", "/v1/peer/list", (ctx) => {
      const { device, tree, path } = peerParams(ctx);
      if (path !== "/") {
        const n = tree.get(path);
        if (!n) throw notFound(`${device.name} has no folder ${path}.`);
        if (n.item.kind !== "folder") throw badRequest(`${path} is a file, not a folder.`);
      }
      const items = [...tree.entries()]
        .filter(([p]) => p !== path && parentOf(p) === path)
        .map(([, n]) => n.item)
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
      return device.online ? { path, items } : { path, items, stale: true, lastSeen: device.lastSeen };
    })
    .add("GET", "/v1/peer/file", (ctx) => {
      const { device, tree, path } = peerParams(ctx);
      const n = tree.get(path);
      if (!n) throw notFound(`${device.name} has no file ${path}.`);
      if (n.item.kind !== "file") throw badRequest(`${path} is a folder.`);
      if (!device.online) throw new HttpError(409, "device_offline", `${device.name} is offline.`);
      sendRange(ctx, n.data ?? new Uint8Array(), n.item.mime);
    })
    .add("GET", "/v1/quota", () => {
      let used = 0;
      for (const n of nodes.values()) used += n.item.size;
      return { usedBytes: used, limitBytes: LIMIT_BYTES };
    })
    .add("GET", "/v1/events", (ctx) => events.open(ctx));

  const server = await serve({ port: opts.port, router, beforeStop: () => events.closeAll() });

  return {
    get url() {
      return server.url;
    },
    get port() {
      return server.port;
    },
    stop: () => server.stop(),
    start: () => server.start(),
    setOnline(deviceId, online) {
      const d = devices.get(deviceId);
      if (!d) throw new Error(`The fake core has no device ${deviceId}.`);
      if (d.online === online) return;
      devices.set(deviceId, { ...d, online, lastSeen: now() });
      // On the next turn of the event loop, as fakeAgent.capture: a test may call this through Playwright's app.evaluate, and
      // a socket write made inside that call left the Electron main process's sockets unserved for seconds under parallel load.
      // Not dead code: see ISSUES 22.
      setImmediate(() => events.emit({ type: online ? "device.online" : "device.offline", deviceId }));
    },
    peerClip: PEER_CLIP,
    maskedPeerClip: MASKED_PEER_CLIP,
  };
}
