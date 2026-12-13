// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T2: the fakes hold synthetic data only (the repository is public). Greps their seed data (as served) and their source
// files for IPv4 addresses other than 127.0.0.1, key shapes, and device names other than pc-<n>.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentStatusSchema, ClipsResponseSchema, DevicesResponseSchema, FsListResponseSchema } from "../../src/contract";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { expectSchema, get, q } from "./helpers";

vi.setConfig({ testTimeout: 15000 });

const here = (p: string) => fileURLToPath(new globalThis.URL(p, import.meta.url));
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
// Built from pieces so this test file never contains the shapes it looks for.
const KEY_SHAPES = [["AK", "IA"], ["gh", "p_"], ["sk", "-ant-"], ["-----", "BEGIN"]].map((p) => p.join(""));

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (/\.(ts|tsx|json|md)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
function filesUnder(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) filesUnder(p, out);
    else out.push(p);
  }
  return out;
}

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
let served = "";
let deviceNames: string[] = [];

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
  await agent.capture({
    id: "seed-probe",
    deviceId: "dev-test",
    sourceApp: "other-app",
    capturedAt: "2026-12-12T10:00:00.000Z",
    type: "text",
    content: "x",
    preview: "x",
    size: 1,
    sha256: "b".repeat(64),
    filter: { status: "clean" },
  });
  const parts: string[] = [];
  const devices = expectSchema(DevicesResponseSchema, (await get(core.url, "/v1/devices")).json);
  deviceNames = devices.devices.map((d) => d.name);
  parts.push(JSON.stringify(devices));
  // The whole Shared tree, to a depth of 6.
  const walk = async (path: string, depth: number) => {
    const l = expectSchema(FsListResponseSchema, (await get(core.url, "/v1/fs/list" + q({ path }))).json);
    parts.push(JSON.stringify(l));
    if (depth < 6) for (const i of l.items) if (i.kind === "folder") await walk(i.path, depth + 1);
  };
  await walk("/", 0);
  for (const p of ["/v1/quota", "/v1/pins"]) parts.push((await get(core.url, p)).text);
  const status = expectSchema(AgentStatusSchema, (await get(agent.url, "/v1/status")).json);
  deviceNames.push(status.device.name);
  parts.push(JSON.stringify(status));
  expectSchema(ClipsResponseSchema, (await get(agent.url, "/v1/clips")).json);
  for (const p of ["/v1/clips", "/v1/local/roots", "/v1/settings/filter"]) parts.push((await get(agent.url, p)).text);
  parts.push(JSON.stringify(core.peerClip), JSON.stringify(core.maskedPeerClip));
  // Whatever the fake Agent put in its temp root.
  for (const f of filesUnder(agent.localRoot)) parts.push(f, readFileSync(f, "latin1"));
  served = parts.join("\n");
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});

describe("fakes: synthetic data only", () => {
  it("has seed data to check (guard against an empty grep)", () => {
    expect(served.length).toBeGreaterThan(500);
    expect(deviceNames.length).toBeGreaterThanOrEqual(3);
  });

  it("served seed data contains no IPv4 address but 127.0.0.1", () => {
    expect((served.match(IPV4) ?? []).filter((ip) => ip !== "127.0.0.1")).toEqual([]);
  });

  it("served seed data contains no real-key shapes", () => {
    for (const shape of KEY_SHAPES) expect(served, `shape ${shape.length} chars`).not.toContain(shape);
  });

  it("device names are only pc-<n>", () => {
    for (const n of deviceNames) expect(n).toMatch(/^pc-\d+$/);
    expect(deviceNames).toEqual(expect.arrayContaining(["pc-1", "pc-2", "pc-3"]));
  });

  it("the fakes' and contract's source files contain no other IPv4 address and no key shapes", () => {
    const files = [...sourceFiles(here("../fakes")), ...sourceFiles(here("../../src/contract")), ...sourceFiles(here("../../src/native"))];
    expect(files.some((f) => /fakeCore\.ts$/.test(f))).toBe(true);
    expect(files.some((f) => /fakeAgent\.ts$/.test(f))).toBe(true);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect({ f, ips: (text.match(IPV4) ?? []).filter((ip) => ip !== "127.0.0.1") }).toEqual({ f, ips: [] });
      for (const shape of KEY_SHAPES) expect({ f, has: text.includes(shape) }).toEqual({ f, has: false });
    }
  });
});
