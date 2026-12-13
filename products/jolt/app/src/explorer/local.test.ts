// SPDX-License-Identifier: AGPL-3.0-only
// T4 (Hrongar): This PC through the Agent (local.ts): paths below the root only, the protected folders filtered again, every
// bridge argument checked in the main process.
import { describe, expect, it } from "vitest";
import { ApiError, type FetchFn } from "./api";
import { checkLocalCall, createHttpLocalApi, isLocalRel, runLocalCall } from "./local";

const ROOT = "/tmp/jolt-root";
const item = (path: string, kind: "file" | "folder" = "file") => ({
  id: `i-${path}`,
  scope: "local",
  name: path.slice(path.lastIndexOf("/") + 1),
  kind,
  mime: "text/plain",
  size: 1,
  sha256: "",
  path,
  sourceDevice: "dev-1",
  sourceApp: "jolt",
  createdAt: "2026-12-12T09:00:00.000Z",
  modifiedAt: "2026-12-12T09:00:00.000Z",
  trashed: false,
  tags: [],
  format: "plain",
});

function fakeAgent(listing: Record<string, ReturnType<typeof item>[]>) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const json = (v: unknown, status = 200) => ({ ok: status < 400, status, json: async () => v, arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(v)).buffer });
  const fetchFn: FetchFn = async (url, init) => {
    calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(init.body as string) : undefined });
    const u = new URL(url);
    if (u.pathname === "/v1/status") return json({ agentVersion: "0.1.0", device: { id: "dev-1", name: "pc-1", os: "linux", agentVersion: "0.1.0", lastSeen: "2026-12-12T09:00:00.000Z", online: true }, tailnetUp: true, coreReachable: true });
    if (u.pathname === "/v1/local/roots") return json({ roots: [{ id: "r", name: "This PC", path: ROOT }] });
    if (u.pathname === "/v1/local/list") return json({ path: u.searchParams.get("path"), items: listing[u.searchParams.get("path")!] ?? [] });
    if (u.pathname === "/v1/local/file") return { ok: true, status: 200, json: async () => null, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    return json({ ok: true });
  };
  return { calls, api: createHttpLocalApi(fetchFn, "http://127.0.0.1:1") };
}

describe("isLocalRel", () => {
  it("takes a /-separated path below the root, never .., \\, NUL or a trailing /", () => {
    for (const ok of ["/", "/Documents", "/Documents/a b.md"]) expect(isLocalRel(ok)).toBe(true);
    for (const bad of ["", "Documents", "/a/../b", "/a/./b", "/a\\b", "/a\0", "/a/", "C:\\x", 3, null]) expect(isLocalRel(bad)).toBe(false);
  });
});

describe("createHttpLocalApi", () => {
  it("lists with OS paths turned into paths below the root, and drops protected folders and anything outside the folder", async () => {
    const { api, calls } = fakeAgent({
      [ROOT]: [item(`${ROOT}/Documents`, "folder"), item(`${ROOT}/.ssh`, "folder"), item("/etc/passwd"), item(`${ROOT}/AppData`, "folder")],
      [`${ROOT}/AppData/Local`]: [item(`${ROOT}/AppData/Local/Netting Agent`, "folder"), item(`${ROOT}/AppData/Local/ok.txt`)],
    });
    expect((await api.list("/")).map((i) => i.path)).toEqual(["/Documents", "/AppData"]);
    expect((await api.list("/AppData/Local")).map((i) => i.path)).toEqual(["/AppData/Local/ok.txt"]);
    expect(calls.find((c) => c.url.includes("/v1/local/list"))!.url).toContain(encodeURIComponent(ROOT));
    expect(await api.info()).toEqual({ pc: "pc-1", deviceId: "dev-1", root: ROOT });
  });

  it("writes with the OS path and base64, renames and trashes; refuses protected folders and the root before any request", async () => {
    const { api, calls } = fakeAgent({});
    await api.write("/Documents/a.txt", new TextEncoder().encode("hi"));
    expect(calls.at(-1)).toEqual({ method: "POST", url: "http://127.0.0.1:1/v1/local/write", body: { path: `${ROOT}/Documents/a.txt`, contentBase64: "aGk=" } });
    await api.rename("/Documents/a.txt", "b.txt");
    expect(calls.at(-1)!.body).toEqual({ path: `${ROOT}/Documents/a.txt`, newName: "b.txt" });
    await api.trash("/Documents/b.txt");
    expect(calls.at(-1)!.body).toEqual({ path: `${ROOT}/Documents/b.txt` });
    const n = calls.length;
    await expect(api.read("/.ssh/id_rsa")).rejects.toBeInstanceOf(ApiError);
    await expect(api.write("/", new Uint8Array())).rejects.toBeInstanceOf(ApiError);
    await expect(api.trash("/")).rejects.toBeInstanceOf(ApiError);
    await expect(api.rename("/a.txt", "../x")).rejects.toBeInstanceOf(ApiError);
    await expect(api.list("/../etc")).rejects.toBeInstanceOf(ApiError);
    expect(calls.length).toBe(n);
    expect([...(await api.read("/Documents/x.bin"))]).toEqual([1, 2, 3]);
  });
});

describe("checkLocalCall (the main process's check of window.jolt.local.call)", () => {
  it("accepts the six operations with their arguments", () => {
    expect(checkLocalCall("info", [])).toEqual({ op: "info", args: [] });
    expect(checkLocalCall("list", ["/Documents"])).toEqual({ op: "list", args: ["/Documents"] });
    const b = new Uint8Array([1]);
    expect(checkLocalCall("write", ["/a.txt", b])).toEqual({ op: "write", args: ["/a.txt", b] });
    expect(checkLocalCall("rename", ["/a.txt", "b.txt"])).toEqual({ op: "rename", args: ["/a.txt", "b.txt"] });
  });

  it("refuses an OS path, .., a protected folder, a bad name, missing bytes and unknown operations", () => {
    const refused = (op: unknown, args: unknown) => expect(() => checkLocalCall(op, args)).toThrow(ApiError);
    refused("list", ["/tmp/jolt-root/Documents/../../etc"]);
    refused("list", ["C:\\Users\\sample"]);
    refused("read", ["/.ssh/id_rsa"]);
    refused("read", ["/AppData/Roaming/Microsoft/Credentials/x"]);
    refused("rename", ["/a.txt", "../b"]);
    refused("rename", ["/a.txt", "a/b"]);
    refused("write", ["/a.txt", "not bytes"]);
    refused("write", ["/a.txt"]);
    refused("delete", ["/a.txt"]);
    refused("list", "/a");
    refused("info", ["x"]);
  });

  it("runLocalCall turns an error into data", async () => {
    const { api } = fakeAgent({});
    expect(await runLocalCall(api, "read", ["/.ssh"])).toEqual({ error: { status: 403, code: "forbidden", message: expect.any(String) } });
    expect(await runLocalCall(api, "trash", ["/a.txt"])).toEqual({ value: null });
  });
});
