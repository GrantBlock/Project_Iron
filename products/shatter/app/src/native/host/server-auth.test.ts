// @vitest-environment node
// T2 review round 1 (Hrongar): the access check compares the remembered key in constant time and uses the async
// scrypt for keys it has not seen (a wrong key never blocks the event loop).
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPasswordAsync } from "./access";
import { createHostServer } from "./server";
import { createStorage } from "./storage";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

describe("host server access check", () => {
  it("verifyPasswordAsync agrees with the hash and never rejects", async () => {
    const h = hashPassword("pässwörd", crypto);
    expect(await verifyPasswordAsync("pässwörd", h, crypto)).toBe(true);
    for (const wrong of ["", "passwort", "pässwörd "]) expect(await verifyPasswordAsync(wrong, h, crypto)).toBe(false);
    for (const broken of ["", "x", "scrypt$a$b"]) expect(await verifyPasswordAsync("pässwörd", broken, crypto)).toBe(false);
  });

  it("the remembered key goes through timingSafeEqual (with a length check), and a near miss is refused", async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-auth-")));
    cleanups.push(() => rmSync(root, { recursive: true, force: true }));
    const calls: number[] = [];
    let syncScrypt = 0;
    const spy = {
      ...crypto,
      scryptSync: (...a: Parameters<typeof crypto.scryptSync>) => (syncScrypt++, crypto.scryptSync(...a)),
      timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => (calls.push(a.byteLength), crypto.timingSafeEqual(a, b)),
    } as typeof crypto;
    const server = createHostServer({ http, crypto: spy, storage: createStorage({ fs, path, root }), accessHash: hashPassword("key-1", crypto) });
    const port = await server.listen(0, "127.0.0.1");
    cleanups.push(() => server.close());
    const get = (key: string) => fetch(`http://127.0.0.1:${port}/sessions`, { headers: { "x-shatter-key": key } }).then((r) => r.status);

    expect(await get("key-1")).toBe(200); // scrypt, then remembered
    calls.length = 0;
    expect(await get("key-1")).toBe(200); // the remembered key: one constant-time compare, no scrypt
    expect(calls).toEqual([5]);
    expect(await get("key-2")).toBe(401); // same length, different: compared in constant time, then refused by scrypt
    expect(await get("key-10")).toBe(401); // a different length never reaches timingSafeEqual with the remembered key
    expect(syncScrypt).toBe(0);
  });
});
