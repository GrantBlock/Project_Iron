// In-memory state of the fake Netting server. Invented fixtures only (fixtures.mjs; ISSUES 3). Everything lives in
// the object `freshState()` returns, so POST /__fake/reset clears it all (data, log, faults, effects, uploads,
// events and open streams). `state.rt` holds the test-control runtime; it is non-enumerable so GET /__fake/state
// (JSON) shows only data. Later tasks add their own slices here.
import { FAKE_TOKEN, seedClips, seedDevices, seedFiles, seedItems, seedNodes, seedPorts, seedSessions } from "./fixtures.mjs";

export const FAKE_VERSION = "0.0.0-fake";

export function freshRuntime() {
  return {
    /** Request log of /api/v1 calls: { n, method, url, headers, status }. */
    log: [],
    /** Pending faults (fail / drop / respond), first match wins, each with `times` left. */
    faults: [],
    /** Applied changes in order: { kind, id, idempotencyKey, body? }. */
    effects: [],
    /** Idempotency store: "METHOD path key" -> { status, body, headers }. */
    idem: new Map(),
    authFailures: 0,
    revoked: false,
    /** Event log ({ id, type, data }) and open SSE responses. */
    events: [],
    streams: new Set(),
    eventOverlap: 0,
    seq: 1000, // H8: past the seed ids (file-1, file-2, ...), so a new "file-N" never takes a seed's id
    /** H3: forced connection state (POST /__fake/connection): online | relayed | no-tailnet | server-down | ca-untrusted. */
    connection: "online",
    /** H3: pairing codes minted by POST /__fake/pairing-code: code -> { expiresAt (ms), used }. */
    codes: new Map(),
    /** H7: open grants per port id (POST /ports/{id}/open) -> expiry (ms); the port proxy serves only granted ports. */
    portGrants: new Map(),
    /** H7: the fake app behind each port id ("test" | "refuse"; seeds are "test"). */
    portApps: new Map(),
    /** H7: every request and WebSocket upgrade that reached a port origin (GET /__fake/port-log). */
    portLog: [],
    /** H7: open WebSocket echo sockets (closed by /__fake/reset). */
    portSockets: new Set(),
    /** H13: the fake Distill build is served (POST /__fake/distill); every request under /hoard/distill/. */
    distillInstalled: true,
    distillLog: [],
  };
}

export function freshState() {
  const files = seedFiles().map((f) => (f.kind === "file" ? { ...f, size: Buffer.byteLength(f.content ?? "") } : f));
  const state = {
    startedAt: Date.now(),
    health: {
      version: FAKE_VERSION,
      diskFreeBytes: 412_316_860_416,
      relay: { enabled: true, region: "[relay-1]" },
      path: "direct",
    },
    devices: seedDevices(),
    /** token -> device id. Pairing hands out FAKE_TOKEN for the first phone. */
    tokens: { [FAKE_TOKEN]: "dev-phone-1" },
    pairingUsed: false,
    nodes: seedNodes(),
    clips: seedClips(),
    sessions: seedSessions(),
    items: seedItems(),
    files,
    ports: seedPorts(),
    /** Uploads: id -> { id, name, mime, size, partSize, partCount, complete, sha256 } (parts live in rt). */
    uploads: {},
  };
  Object.defineProperty(state, "rt", { value: freshRuntime(), enumerable: false, writable: true });
  return state;
}

/** A new id with a prefix, unique within this state. */
export const nextId = (state, prefix) => `${prefix}-${++state.rt.seq}`;

/** Shallow-per-slice merge: `{ health: { path: "relayed" } }` changes only that field of that slice. */
export function patchState(state, patch) {
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (key === "rt") continue;
    const cur = state[key];
    state[key] =
      cur && typeof cur === "object" && !Array.isArray(cur) && value && typeof value === "object" && !Array.isArray(value)
        ? { ...cur, ...value }
        : value;
  }
  return state;
}
