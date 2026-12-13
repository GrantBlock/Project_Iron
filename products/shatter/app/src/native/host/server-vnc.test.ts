// @vitest-environment node
// T8 (Coder): the host server's /vnc bridge for Connected PCs: the same access password as every other route (401),
// then the bridge rule (403), then bytes through to the VNC server; closing the server closes the bridge.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createFakeRfb } from "../../../tests/fixtures/fake-rfb.mjs";
import { connectWs } from "../vnc/ws";
import { hashPassword } from "./access";
import { createHostServer } from "./server";
import { createStorage } from "./storage";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

describe("host server /vnc", () => {
  it("needs the access password, then an allowed target, then pipes the VNC bytes", async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-vnc-")));
    cleanups.push(() => rmSync(root, { recursive: true, force: true }));
    const fake = createFakeRfb({ width: 8, height: 8 });
    const vncPort = await fake.listen(0, "127.0.0.1");
    cleanups.push(() => fake.close());
    const asked: string[] = [];
    const server = createHostServer({
      http,
      crypto,
      storage: createStorage({ fs, path, root }),
      accessHash: hashPassword("key-1", crypto),
      vnc: { allow: (h, p) => (asked.push(`${h}:${p}`), p === vncPort) },
    });
    const port = await server.listen(0, "127.0.0.1");
    const open = (key: string | null, target: string) => connectWs({ request: http.request, host: "127.0.0.1", port, path: `/vnc?target=${encodeURIComponent(target)}`, headers: key ? { "x-shatter-key": key } : {} });

    await expect(open(null, `127.0.0.1:${vncPort}`)).rejects.toThrow(/access password/);
    await expect(open("nope", `127.0.0.1:${vncPort}`)).rejects.toThrow(/access password/);
    expect(asked).toEqual([]); // refused before the rule is even asked
    await expect(open("key-1", "127.0.0.1:1")).rejects.toThrow(/not a VNC shortcut/);
    expect(fake.stats.connections).toBe(0);

    const ws = await open("key-1", `127.0.0.1:${vncPort}`);
    const got: Buffer[] = [];
    ws.onMessage((d) => got.push(d));
    await expect.poll(() => Buffer.concat(got).toString("latin1")).toBe("RFB 003.008\n");
    const closed = new Promise<void>((r) => ws.onClose(r));
    await server.close();
    await closed;
    await expect.poll(() => fake.stats.open).toBe(0);
  });
});
