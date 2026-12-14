// @vitest-environment node
// Coder's unit tests (Hrongar): PATCH /me { name } (Draft, ISSUES 14) in the contract, the fake and the outbox.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Device, DeviceRename } from "@hoard/netting-api";
import { createClient, createMemoryStorage } from "@hoard/netting-client";
import { createFake } from "../../fake/server.mjs";

const TOKEN = "hoard-fake-token-0001";
let base = "";
let close: () => void = () => undefined;
const post = async (path: string, body: unknown = {}) =>
  (await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const client = () => createClient({ baseUrl: base, token: TOKEN, fetch, storage: createMemoryStorage(), retries: 0 });
const effects = async () => ((await (await fetch(base + "/__fake/effects")).json()).changes as { kind: string; body?: string }[]).filter((e) => e.kind === "rename");

beforeAll(async () => {
  const server = createServer(createFake().handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterAll(() => close());

describe("PATCH /me (Draft)", () => {
  it("the zod schema trims and allows 1 to 40 characters; openapi documents it as Draft", () => {
    expect(DeviceRename.parse({ name: "  [phone-9] " })).toEqual({ name: "[phone-9]" });
    expect(DeviceRename.safeParse({ name: "   " }).success).toBe(false);
    expect(DeviceRename.safeParse({ name: "x".repeat(41) }).success).toBe(false);
    const yaml = readFileSync(new URL("../../../packages/netting-api/openapi.yaml", import.meta.url), "utf8");
    expect(yaml).toMatch(/\/me:\n(?:.*\n)*?\s{4}patch:/);
    expect(yaml).toMatch(/DeviceRename:\n\s+type: object\n\s+description: Draft/);
  });

  it("the fake renames once (idempotent), trims, refuses bad names", async () => {
    await post("/__fake/reset");
    const c = client();
    const r = await c.request({ method: "PATCH", path: "/me", body: { name: " [phone-9] " }, schema: Device });
    expect(r.name).toBe("[phone-9]");
    await c.request({ method: "PATCH", path: "/me", body: { name: "[phone-9]" }, schema: Device });
    expect(await effects()).toHaveLength(1);
    expect((await c.request({ path: "/me", schema: Device })).name).toBe("[phone-9]");
    await expect(c.request({ method: "PATCH", path: "/me", body: { name: "x".repeat(41) }, schema: Device })).rejects.toMatchObject({ status: 400 });
  });

  it("an offline rename waits in the outbox and is sent on the next flush", async () => {
    await post("/__fake/reset");
    await post("/__fake/drop", { match: "PATCH /api/v1/me" });
    const c = client();
    await c.outbox.enqueue("rename", { name: "[phone-8]" });
    expect((await c.outbox.flush()).blocked).toBe("network");
    expect(c.outbox.pendingCount).toBe(1);
    const r = await c.outbox.flush();
    expect(r).toMatchObject({ sent: 1, remaining: 0 });
    expect((await effects()).map((e) => e.body)).toEqual(["[phone-8]"]);
  });
});
