// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { startFilesEnv, closeAll, member, create, createOk, put, readText, sharedHas, DAY, Item, TrashEntry } from "./helpers";

afterEach(closeAll);
const maint = (env: any) => env.core.maintenance.run();

describe("delete -> Trash, restore, purge - SPEC 2.5 N22", () => {
  it("DELETE returns a TrashEntry (reason delete, expiresAt = trashedAt + 30 days); the item is gone from reads and lists", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "d/[doc-1].txt", "bye");
    const r = await env.req("DELETE", `/files/${it1.id}`, { token: m.token });
    expect(r.status).toBe(200);
    const te = TrashEntry.parse(r.body);
    expect(te).toMatchObject({ itemId: it1.id, path: "d/[doc-1].txt", reason: "delete" });
    expect([m.userId, m.deviceId]).toContain(te.trashedBy);
    expect(Date.parse(te.expiresAt) - Date.parse(te.trashedAt)).toBe(30 * DAY);
    expect(Date.parse(te.trashedAt)).toBe(env.clock.now());
    for (const p of [`/files/${it1.id}`, `/files/${it1.id}/meta`, "/files/by-path?path=d%2F%5Bdoc-1%5D.txt"]) expect((await env.req("GET", p, { token: m.token })).status, p).toBe(404);
    expect((await env.req("GET", "/files?path=d", { token: m.token })).body.items).toEqual([]);
    const t = await env.req("GET", "/trash", { token: m.token });
    expect(t.body.items.map((e: any) => e.id)).toEqual([te.id]);
  });
  it("restore: same item id, path and content, version kept (A); the path is free again after delete; restore twice is 404", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "back");
    await put(env, m.token, it1.id, 1, "back v2");
    const te = (await env.req("DELETE", `/files/${it1.id}`, { token: m.token })).body;
    expect((await create(env, m.token, "[doc-1].txt", "new tenant")).status).toBe(201);
    // path taken now -> 409, entry stays
    expect((await env.req("POST", `/trash/${te.id}/restore`, { token: m.token })).status).toBe(409);
    const taken = (await env.req("GET", "/files/by-path?path=%5Bdoc-1%5D.txt", { token: m.token })).body;
    await env.req("DELETE", `/files/${taken.id}`, { token: m.token });
    const r = await env.req("POST", `/trash/${te.id}/restore`, { token: m.token });
    expect(r.status).toBe(200);
    expect(Item.parse(r.body)).toMatchObject({ id: it1.id, path: "[doc-1].txt", version: 2, trashed: false });
    expect(await readText(env, m.token, it1.id)).toBe("back v2");
    expect((await env.req("POST", `/trash/${te.id}/restore`, { token: m.token })).status).toBe(404);
  });
  it("purge (DELETE /trash/{id}) removes the entry for good: restore 404, bytes gone from <dataDir>/shared", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "purge-marker-77");
    const te = (await env.req("DELETE", `/files/${it1.id}`, { token: m.token })).body;
    expect(sharedHas(env.dataDir, m.userId, "purge-marker-77")).toBe(true);
    const r = await env.req("DELETE", `/trash/${te.id}`, { token: m.token });
    expect([200, 204]).toContain(r.status);
    expect((await env.req("GET", "/trash", { token: m.token })).body.items).toEqual([]);
    expect((await env.req("POST", `/trash/${te.id}/restore`, { token: m.token })).status).toBe(404);
    expect(sharedHas(env.dataDir, m.userId, "purge-marker-77")).toBe(false);
    expect((await env.req("DELETE", `/trash/${te.id}`, { token: m.token })).status).toBe(404);
  });
  it("deleting a folder trashes it with its children; restore brings them back (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    await createOk(env, m.token, "proj/a.txt", "A");
    const folder = (await env.req("GET", "/files/by-path?path=proj", { token: m.token })).body;
    const te = await env.req("DELETE", `/files/${folder.id}`, { token: m.token });
    expect(te.status).toBe(200);
    expect((await env.req("GET", "/files/by-path?path=proj%2Fa.txt", { token: m.token })).status).toBe(404);
    expect((await env.req("POST", `/trash/${te.body.id}/restore`, { token: m.token })).status).toBe(200);
    expect((await env.req("GET", "/files/by-path?path=proj%2Fa.txt", { token: m.token })).status).toBe(200);
  });
});

describe("Trash expiry: 30 days, fake clock + core.maintenance.run() (A)", () => {
  it("entries stay until expiresAt and are removed by the first maintenance run after it", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const a = await createOk(env, m.token, "a.txt", "old-marker-1");
    const te = (await env.req("DELETE", `/files/${a.id}`, { token: m.token })).body;
    env.clock.advance(15 * DAY);
    const b = await createOk(env, m.token, "b.txt", "young-marker-2");
    const teB = (await env.req("DELETE", `/files/${b.id}`, { token: m.token })).body;
    env.clock.advance(15 * DAY - 1);
    await maint(env);
    expect((await env.req("GET", "/trash", { token: m.token })).body.items).toHaveLength(2);
    env.clock.advance(1);
    await maint(env);
    const t = await env.req("GET", "/trash", { token: m.token });
    expect(t.body.items.map((e: any) => e.id)).toEqual([teB.id]);
    expect((await env.req("POST", `/trash/${te.id}/restore`, { token: m.token })).status).toBe(404);
    expect(sharedHas(env.dataDir, m.userId, "old-marker-1")).toBe(false);
    expect(sharedHas(env.dataDir, m.userId, "young-marker-2")).toBe(true);
    env.clock.advance(15 * DAY);
    await maint(env);
    expect((await env.req("GET", "/trash", { token: m.token })).body.items).toEqual([]);
  });
  it("restoring just before expiry works", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const a = await createOk(env, m.token, "a.txt");
    const te = (await env.req("DELETE", `/files/${a.id}`, { token: m.token })).body;
    env.clock.advance(30 * DAY - 1000);
    await maint(env);
    expect((await env.req("POST", `/trash/${te.id}/restore`, { token: m.token })).status).toBe(200);
  });
});

describe("overwrite of a plain file (A: only when the client asks ?conflict=overwrite)", () => {
  it("POST /files onto an existing path is 409 by default; with ?conflict=overwrite the old item goes to Trash with reason overwrite and the path holds the new content", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const old = await createOk(env, m.token, "[doc-1].txt", "old-content");
    expect((await create(env, m.token, "[doc-1].txt", "new-content")).status).toBe(409);
    expect((await env.req("GET", "/trash", { token: m.token })).body.items).toEqual([]);
    const r = await env.req("POST", "/files?conflict=overwrite", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: "[doc-1].txt", kind: "file", body: "new-content" } });
    expect([200, 201]).toContain(r.status);
    expect(Item.parse(r.body).path).toBe("[doc-1].txt");
    expect(await readText(env, m.token, r.body.id)).toBe("new-content");
    const t = (await env.req("GET", "/trash", { token: m.token })).body.items;
    expect(t).toHaveLength(1);
    expect(TrashEntry.parse(t[0])).toMatchObject({ reason: "overwrite", path: "[doc-1].txt" });
    expect(sharedHas(env.dataDir, m.userId, "old-content")).toBe(true);
    expect(old.id).toBeTruthy();
  });
  it("a plain PUT never creates a Trash entry (history only)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt");
    await put(env, m.token, it1.id, 1, "v2");
    expect((await env.req("GET", "/trash", { token: m.token })).body.items).toEqual([]);
  });
  it("?conflict=overwrite onto a folder is still 409", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    await createOk(env, m.token, "dir/a.txt");
    const r = await env.req("POST", "/files?conflict=overwrite", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: "dir", kind: "file", body: "x" } });
    expect(r.status).toBe(409);
  });
});

describe("move and copy", () => {
  it("move keeps the id, changes the path and name, keeps content and version; old path 404", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "a/[doc-1].txt", "mv");
    const r = await env.req("POST", `/files/${it1.id}/move`, { token: m.token, json: { path: "b/[doc-2].txt" } });
    expect(r.status).toBe(200);
    expect(Item.parse(r.body)).toMatchObject({ id: it1.id, path: "b/[doc-2].txt", name: "[doc-2].txt" });
    expect((await env.req("GET", "/files/by-path?path=a%2F%5Bdoc-1%5D.txt", { token: m.token })).status).toBe(404);
    expect(await readText(env, m.token, it1.id)).toBe("mv");
  });
  it("move onto an existing path is 409 and changes nothing; moving a folder moves its children (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const a = await createOk(env, m.token, "a.txt", "A"); await createOk(env, m.token, "b.txt", "B");
    expect((await env.req("POST", `/files/${a.id}/move`, { token: m.token, json: { path: "b.txt" } })).status).toBe(409);
    expect((await env.req("GET", `/files/${a.id}/meta`, { token: m.token })).body.path).toBe("a.txt");
    await createOk(env, m.token, "dir/c.txt", "C");
    const dir = (await env.req("GET", "/files/by-path?path=dir", { token: m.token })).body;
    expect((await env.req("POST", `/files/${dir.id}/move`, { token: m.token, json: { path: "dir2" } })).status).toBe(200);
    expect((await env.req("GET", "/files/by-path?path=dir2%2Fc.txt", { token: m.token })).status).toBe(200);
  });
  it("copy makes a new id with the same content, version 1 (A); the source is untouched; 409 on clash; replay with the same Idempotency-Key gives the same copy", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const a = await createOk(env, m.token, "a.txt", "copy-me");
    await put(env, m.token, a.id, 1, "copy-me 2");
    const key = randomUUID();
    const c = await env.req("POST", `/files/${a.id}/copy`, { token: m.token, headers: { "idempotency-key": key }, json: { path: "a-copy.txt" } });
    expect(c.status).toBe(201);
    expect(Item.parse(c.body)).toMatchObject({ path: "a-copy.txt", version: 1 });
    expect(c.body.id).not.toBe(a.id);
    expect(await readText(env, m.token, c.body.id)).toBe("copy-me 2");
    const again = await env.req("POST", `/files/${a.id}/copy`, { token: m.token, headers: { "idempotency-key": key }, json: { path: "a-copy.txt" } });
    expect(again.body.id).toBe(c.body.id);
    expect((await env.req("POST", `/files/${a.id}/copy`, { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: "a-copy.txt" } })).status).toBe(409);
    expect((await env.req("GET", `/files/${a.id}/meta`, { token: m.token })).body).toMatchObject({ path: "a.txt", version: 2 });
  });
});
