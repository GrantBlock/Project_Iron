// @vitest-environment node
// T5 acceptance (Lydia, written before the code): this PC's local clip history (D21) and Pin (D7, D20).
// Types LocalClip and HistoryEntry: see the header of capture.test.ts.
//
// What the app must provide, exported from `src/native/clipboard/index.ts`:
//   CLIP_COUNT = { min: 5, max: 15, default: 10 }; STORAGE_LIMIT_DEFAULT = 250 * 1024 * 1024 (bytes)   (D21)
//   ClipLimits = { count: number; storageBytes: number }
//   normalizeLimits(l?: Partial<ClipLimits>): ClipLimits
//     count rounded to an integer and clamped to 5–15; missing or not a finite number → 10. storageBytes: missing,
//     not finite or ≤ 0 → 250 MB; else rounded down to an integer.
//   createClipHistory(opts?: { limits?: Partial<ClipLimits> }): ClipHistory
//   ClipHistory {
//     add(entry: HistoryEntry): void
//     list(sessionId: string): LocalClip[]      newest (last added) first; a fresh array each call
//     get(clipId: string): HistoryEntry | null
//     limits(): ClipLimits                       normalized
//     setLimits(l: Partial<ClipLimits>): void    merges l into the current limits, normalizes, then drops at once whatever is over the new limits
//     bytes(): number                            sum of clip.size of every kept clip
//   }
//   Limits (D21: the oldest clip drops when either limit is reached):
//     clip count applies per session (A): a session keeps its newest `count` clips;
//     the storage limit applies to the whole PC (A): while bytes() > storageBytes the oldest clip of any session drops;
//     a single clip larger than the storage limit is not kept at all (nothing else drops for it) (A).
//   PIN_LIMIT = 100 * 1024 * 1024 (bytes, D20)
//   canPin(clip: LocalClip): null | "flagged" | "too-large"
//     "flagged" for a masked clip (improvement 9: never pinned); "too-large" when the sum of clip.files sizes is over
//     PIN_LIMIT (exactly PIN_LIMIT is allowed); null when it can be pinned.
//   class ClipRefusedError extends Error { reason: "flagged" | "too-large" | "not-found" }
//   pinClip(opts: {
//     client: Pick<ShatterClient, "addClip">;           src/native/client/index.ts (T4)
//     history: ClipHistory;
//     readFile: (path: string) => Promise<Uint8Array>;   reads a file clip's bytes (only after canPin passed)
//     clipId: string;
//   }): Promise<Clip>
//     Rejects with ClipRefusedError, sending nothing, when the clip is unknown ("not-found") or canPin refuses.
//     Else calls client.addClip(clip.sessionId, { type, origin, name, sourcePC, files: [{ name: files[0].name,
//     data: base64 of the entry's data (or of readFile(path) for a file) }] }) once and resolves with the host's Clip.
//     The local clip stays in the history.
import { describe, expect, it } from "vitest";
import {
  CLIP_COUNT,
  ClipRefusedError,
  PIN_LIMIT,
  STORAGE_LIMIT_DEFAULT,
  canPin,
  createClipHistory,
  normalizeLimits,
  pinClip,
  type HistoryEntry,
  type LocalClip,
} from "./index";

const MB = 1024 * 1024;
let seq = 0;
function entry(over: Partial<LocalClip> = {}, data?: Uint8Array | null, path: string | null = null): HistoryEntry {
  seq += 1;
  const text = over.text === undefined ? `clip ${seq}` : over.text;
  const bytes = data !== undefined ? data : text === null ? null : new TextEncoder().encode(text);
  const size = over.size ?? (bytes ? bytes.length : 0);
  const clip: LocalClip = {
    id: `c${seq}`,
    sessionId: "s-1",
    type: "text",
    origin: "other-app",
    name: `clip ${seq}`,
    preview: text ?? "",
    text,
    files: [{ name: "clip.txt", size }],
    size,
    sourcePC: "pc-2",
    createdAt: new Date(Date.UTC(2026, 11, 11, 12, 0, seq)).toISOString(),
    scope: "local",
    flagged: false,
    reasons: [],
    ...over,
  };
  return { clip, data: bytes, path };
}

describe("T5 limits", () => {
  it("defaults: 10 clips, 250 MB", () => {
    expect(CLIP_COUNT).toEqual({ min: 5, max: 15, default: 10 });
    expect(STORAGE_LIMIT_DEFAULT).toBe(250 * MB);
    expect(normalizeLimits()).toEqual({ count: 10, storageBytes: 250 * MB });
    expect(createClipHistory().limits()).toEqual({ count: 10, storageBytes: 250 * MB });
  });

  it("normalizes the clip count to 5–15 and the storage limit to a positive integer", () => {
    expect(normalizeLimits({ count: 3 }).count).toBe(5);
    expect(normalizeLimits({ count: 20 }).count).toBe(15);
    expect(normalizeLimits({ count: 7.6 }).count).toBe(8);
    expect(normalizeLimits({ count: Number.NaN }).count).toBe(10);
    expect(normalizeLimits({ count: Infinity }).count).toBe(10);
    expect(normalizeLimits({ storageBytes: 0 }).storageBytes).toBe(250 * MB);
    expect(normalizeLimits({ storageBytes: -5 }).storageBytes).toBe(250 * MB);
    expect(normalizeLimits({ storageBytes: 1234.9 }).storageBytes).toBe(1234);
  });
});

describe("T5 local clip history", () => {
  it("keeps the newest 10 per session by default; the oldest drops", () => {
    const h = createClipHistory();
    const added = Array.from({ length: 11 }, () => entry());
    for (const e of added) h.add(e);
    expect(h.list("s-1").map((c) => c.id)).toEqual(added.slice(1).reverse().map((e) => e.clip.id));
    expect(h.get(added[0].clip.id)).toBeNull();
    expect(h.get(added[10].clip.id)).toEqual(added[10]);
  });

  for (const count of [5, 15]) {
    it(`a clip count of ${count} keeps ${count}`, () => {
      const h = createClipHistory({ limits: { count } });
      const added = Array.from({ length: count + 3 }, () => entry());
      for (const e of added) h.add(e);
      expect(h.list("s-1").map((c) => c.id)).toEqual(added.slice(3).reverse().map((e) => e.clip.id));
    });
  }

  it("the clip count is per session", () => {
    const h = createClipHistory({ limits: { count: 5 } });
    const a = Array.from({ length: 5 }, () => entry({ sessionId: "A" }));
    const b = Array.from({ length: 6 }, () => entry({ sessionId: "B" }));
    for (let i = 0; i < 6; i++) {
      if (a[i]) h.add(a[i]);
      h.add(b[i]);
    }
    expect(h.list("A")).toHaveLength(5);
    expect(h.list("B").map((c) => c.id)).toEqual(b.slice(1).reverse().map((e) => e.clip.id));
    expect(h.list("C")).toEqual([]);
  });

  it("the storage limit drops the oldest clip of any session", () => {
    const h = createClipHistory({ limits: { storageBytes: 1000 } });
    const one = entry({ sessionId: "A" }, new Uint8Array(400));
    const two = entry({ sessionId: "B" }, new Uint8Array(400));
    const three = entry({ sessionId: "B" }, new Uint8Array(400));
    h.add(one);
    h.add(two);
    expect(h.bytes()).toBe(800);
    h.add(three);
    expect(h.list("A")).toEqual([]);
    expect(h.list("B").map((c) => c.id)).toEqual([three.clip.id, two.clip.id]);
    expect(h.bytes()).toBe(800);
  });

  it("a clip bigger than the storage limit is not kept, and nothing drops for it", () => {
    const h = createClipHistory({ limits: { storageBytes: 1000 } });
    const small = entry({}, new Uint8Array(100));
    const huge = entry({ type: "image", text: null, name: "image.png", files: [{ name: "image.png", size: 1001 }] }, new Uint8Array(1001));
    h.add(small);
    h.add(huge);
    expect(h.list("s-1").map((c) => c.id)).toEqual([small.clip.id]);
    expect(h.get(huge.clip.id)).toBeNull();
  });

  it("file clips (kept by reference, size 0) do not use storage", () => {
    const h = createClipHistory({ limits: { storageBytes: 1000 } });
    const f = entry({ type: "file", text: null, name: "big.iso", files: [{ name: "big.iso", size: 4000 * MB }], size: 0 }, null, "/data/big.iso");
    h.add(f);
    expect(h.bytes()).toBe(0);
    expect(h.list("s-1").map((c) => c.id)).toEqual([f.clip.id]);
  });

  it("lowering the limits drops clips at once", () => {
    const h = createClipHistory();
    const added = Array.from({ length: 10 }, () => entry({}, new Uint8Array(100)));
    for (const e of added) h.add(e);
    h.setLimits({ count: 6 });
    expect(h.limits().count).toBe(6);
    expect(h.list("s-1").map((c) => c.id)).toEqual(added.slice(4).reverse().map((e) => e.clip.id));
    h.setLimits({ storageBytes: 250 });
    expect(h.list("s-1").map((c) => c.id)).toEqual(added.slice(8).reverse().map((e) => e.clip.id));
    h.setLimits({ count: 99 });
    expect(h.limits()).toEqual({ count: 15, storageBytes: 250 });
  });

  it("list() gives a fresh array", () => {
    const h = createClipHistory();
    h.add(entry());
    h.list("s-1").length = 0;
    expect(h.list("s-1")).toHaveLength(1);
  });
});

type AddClip = (sessionId: string, body: unknown) => Promise<unknown>;
function fakeClient() {
  const calls: { sessionId: string; body: { type: string; origin: string; name: string; sourcePC: string; files: { name: string; data: string }[] } }[] = [];
  const addClip: AddClip = async (sessionId, body) => {
    calls.push({ sessionId, body: body as never });
    return { id: `host-${calls.length}`, sessionId, scope: "communal" };
  };
  return { client: { addClip } as never, calls };
}

describe("T5 Pin (D7, D20)", () => {
  it(`canPin: masked → flagged; over ${PIN_LIMIT} bytes → too-large; exactly the limit is fine`, () => {
    expect(PIN_LIMIT).toBe(100 * MB);
    expect(canPin(entry().clip)).toBeNull();
    expect(canPin(entry({ flagged: true, reasons: ["api-token"] }).clip)).toBe("flagged");
    expect(canPin(entry({ type: "file", text: null, files: [{ name: "a.bin", size: 100 * MB }], size: 0 }).clip)).toBeNull();
    expect(canPin(entry({ type: "file", text: null, files: [{ name: "a.bin", size: 100 * MB + 1 }], size: 0 }).clip)).toBe("too-large");
    expect(canPin(entry({ type: "image", text: null, files: [{ name: "image.png", size: 100 * MB + 1 }] }, new Uint8Array(0)).clip)).toBe("too-large");
  });

  it("pins a Markdown clip: one addClip with its text as clip.md", async () => {
    const h = createClipHistory();
    const text = "## Bracket review\n\nA 3 mm fillet.";
    const e = entry({ type: "markdown", origin: "claude-app", name: "Bracket review", text, files: [{ name: "clip.md", size: text.length }] });
    h.add(e);
    const { client, calls } = fakeClient();
    const got = await pinClip({ client, history: h, readFile: async () => { throw new Error("not a file clip"); }, clipId: e.clip.id });
    expect(got).toEqual({ id: "host-1", sessionId: "s-1", scope: "communal" });
    expect(calls).toEqual([
      { sessionId: "s-1", body: { type: "markdown", origin: "claude-app", name: "Bracket review", sourcePC: "pc-2", files: [{ name: "clip.md", data: Buffer.from(text).toString("base64") }] } },
    ]);
    expect(h.get(e.clip.id)).toEqual(e);
  });

  it("pins an image with its bytes and a file read through readFile", async () => {
    const h = createClipHistory();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
    const img = entry({ type: "image", origin: "chatgpt-app", name: "image.png", text: null, preview: "", files: [{ name: "image.png", size: png.length }] }, png);
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const file = entry({ type: "file", name: "drawing.dxf", text: null, preview: "", files: [{ name: "drawing.dxf", size: 5 }], size: 0 }, null, "C:\\work\\drawing.dxf");
    h.add(img);
    h.add(file);
    const { client, calls } = fakeClient();
    const reads: string[] = [];
    const readFile = async (p: string) => {
      reads.push(p);
      return bytes;
    };
    await pinClip({ client, history: h, readFile, clipId: img.clip.id });
    await pinClip({ client, history: h, readFile, clipId: file.clip.id });
    expect(reads).toEqual(["C:\\work\\drawing.dxf"]);
    expect(calls.map((c) => c.body)).toEqual([
      { type: "image", origin: "chatgpt-app", name: "image.png", sourcePC: "pc-2", files: [{ name: "image.png", data: Buffer.from(png).toString("base64") }] },
      { type: "file", origin: "other-app", name: "drawing.dxf", sourcePC: "pc-2", files: [{ name: "drawing.dxf", data: Buffer.from(bytes).toString("base64") }] },
    ]);
  });

  it("refuses a masked clip, a too-large clip and an unknown id without sending anything", async () => {
    const h = createClipHistory();
    const masked = entry({ type: "markdown", flagged: true, reasons: ["api-token"], text: "KEY=[masked]" });
    const big = entry({ type: "file", text: null, files: [{ name: "big.iso", size: 100 * MB + 1 }], size: 0 }, null, "/data/big.iso");
    h.add(masked);
    h.add(big);
    const { client, calls } = fakeClient();
    const reads: string[] = [];
    const readFile = async (p: string) => {
      reads.push(p);
      return new Uint8Array(0);
    };
    for (const [clipId, reason] of [
      [masked.clip.id, "flagged"],
      [big.clip.id, "too-large"],
      ["no-such-clip", "not-found"],
    ] as const) {
      const err = await pinClip({ client, history: h, readFile, clipId }).then(
        () => null,
        (x: unknown) => x,
      );
      expect(err, clipId).toBeInstanceOf(ClipRefusedError);
      expect((err as ClipRefusedError).reason).toBe(reason);
    }
    expect(calls).toEqual([]);
    expect(reads).toEqual([]);
  });
});
