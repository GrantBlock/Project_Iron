import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_GLB_BYTES } from "../../../../../lib/local-store";
import * as versionRoute from "./[versionId]/route";
import { GET, POST } from "./route";

const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
const context = (modelId = "frame") => ({ params: Promise.resolve({ modelId }) });
const url = (label = "Original", modelId = "frame") => `http://127.0.0.1/api/models/${modelId}/versions?label=${label}`;

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "designer-route-"));
  process.env.DESIGNER_DATA_DIR = root;
});
afterEach(async () => {
  delete process.env.DESIGNER_DATA_DIR;
  await rm(root, { recursive: true, force: true });
});

/** A body of `total` bytes streamed in 1 MB chunks, counting how many chunks were pulled. */
function streamOf(total: number) {
  const chunk = new Uint8Array(1024 * 1024);
  chunk.set(GLB);
  const state = { pulled: 0, cancelled: false };
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= total) return controller.close();
      const size = Math.min(chunk.byteLength, total - sent);
      sent += size;
      state.pulled += 1;
      controller.enqueue(chunk.slice(0, size));
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { stream, state };
}

function streamedPost(total: number, contentType = "model/gltf-binary") {
  const { stream, state } = streamOf(total);
  const request = new Request(url(), {
    method: "POST",
    headers: { "content-type": contentType },
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  return { request, state };
}

describe("POST /api/models/[modelId]/versions", () => {
  it("saves a GLB and returns the version (201)", async () => {
    const response = await POST(
      new Request(url(), { method: "POST", headers: { "content-type": "model/gltf-binary" }, body: GLB }),
      context(),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: "v1", modelId: "frame", label: "Original" });
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("accepts a streamed body without Content-Length under the cap", async () => {
    const { request } = streamedPost(3 * 1024 * 1024);
    expect(request.headers.get("content-length")).toBeNull();
    const response = await POST(request, context());
    expect(response.status).toBe(201);
  });

  it("stops a streamed body without Content-Length once it passes the cap (413)", async () => {
    const { request, state } = streamedPost(MAX_GLB_BYTES + 20 * 1024 * 1024);
    expect(request.headers.get("content-length")).toBeNull();
    const response = await POST(request, context());
    expect(response.status).toBe(413);
    expect(state.cancelled).toBe(true);
    // Stopped just past the cap (50 MB in 1 MB chunks), not after the whole 70 MB.
    expect(state.pulled).toBeLessThanOrEqual(MAX_GLB_BYTES / (1024 * 1024) + 2);
    expect(await readdir(root)).toEqual([]);
  });

  it.each([["abc"], [""], ["-1"], ["1e9"]])("treats Content-Length %j as unknown and still caps the stream", async (length) => {
    const { stream } = streamOf(MAX_GLB_BYTES + 1024 * 1024);
    const request = new Request(url(), {
      method: "POST",
      headers: { "content-type": "model/gltf-binary" },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    // Request drops a hand-set Content-Length; give the handler the raw header as a server would.
    const headers = new Headers(request.headers);
    headers.set("content-length", length);
    const raw = { headers, body: request.body, url: request.url } as unknown as Request;
    expect((await POST(raw, context())).status).toBe(413);
  });

  it("rejects a declared Content-Length over the cap without reading the body (413)", async () => {
    const { stream, state } = streamOf(MAX_GLB_BYTES + 1);
    const headers = new Headers({ "content-type": "model/gltf-binary", "content-length": String(MAX_GLB_BYTES + 1) });
    const raw = { headers, body: stream, url: url() } as unknown as Request;
    expect((await POST(raw, context())).status).toBe(413);
    // At most the one chunk a ReadableStream pulls by itself to fill its queue.
    expect(state.pulled).toBeLessThanOrEqual(1);
  });

  it.each([["application/octet-stream"], ["text/plain"], ["application/x-www-form-urlencoded"], ["multipart/form-data; boundary=x"], [null]])(
    "refuses Content-Type %j (415) and saves nothing",
    async (type) => {
      const headers: Record<string, string> = type === null ? {} : { "content-type": type };
      const response = await POST(new Request(url(), { method: "POST", headers, body: GLB }), context());
      expect(response.status).toBe(415);
      expect(await readdir(root)).toEqual([]);
    },
  );

  it("accepts model/gltf-binary with parameters and any case", async () => {
    const response = await POST(
      new Request(url(), { method: "POST", headers: { "content-type": "Model/GLTF-Binary; charset=binary" }, body: GLB }),
      context(),
    );
    expect(response.status).toBe(201);
  });

  it("refuses a body that is not a GLB (400)", async () => {
    const response = await POST(
      new Request(url(), { method: "POST", headers: { "content-type": "model/gltf-binary" }, body: "hello" }),
      context(),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Not a GLB file" });
  });
});

describe("GET routes", () => {
  it("send nosniff on the list, the GLB and errors", async () => {
    await POST(new Request(url(), { method: "POST", headers: { "content-type": "model/gltf-binary" }, body: GLB }), context());
    const list = await GET(new Request(url()), context());
    expect(list.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = await versionRoute.GET(new Request(url()), {
      params: Promise.resolve({ modelId: "frame", versionId: "v1" }),
    });
    expect(bytes.headers.get("content-type")).toBe("model/gltf-binary");
    expect(bytes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(GLB);
    const missing = await versionRoute.GET(new Request(url()), {
      params: Promise.resolve({ modelId: "frame", versionId: "v9" }),
    });
    expect(missing.status).toBe(404);
    expect(missing.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
