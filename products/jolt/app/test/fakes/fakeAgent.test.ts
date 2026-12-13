// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T2 review r1 (Coder's own tests beside Lydia's contract tests): path checks of the fake Agent's Local endpoints.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { start as startAgent } from "./fakeAgent";
import { start as startCore } from "./fakeCore";

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
const list = (path: string) => fetch(`${agent.url}/v1/local/list?${new URLSearchParams({ path })}`);
const file = (path: string) => fetch(`${agent.url}/v1/local/file?${new URLSearchParams({ path })}`);

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});

describe("fake Agent local paths", () => {
  it("a name that starts with two dots is still inside the root", async () => {
    writeFileSync(join(agent.localRoot, "..a.txt"), "dots");
    const r = await file(join(agent.localRoot, "..a.txt"));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("dots");
    const names = ((await (await list(agent.localRoot)).json()) as { items: { name: string }[] }).items.map((i) => i.name);
    expect(names).toContain("..a.txt");
  });

  it("protected folders are compared without regard to case", async () => {
    mkdirSync(join(agent.localRoot, ".SSH"), { recursive: true });
    writeFileSync(join(agent.localRoot, ".SSH", "x"), "synthetic");
    expect((await list(join(agent.localRoot, ".SSH"))).status).toBe(403);
    expect((await file(join(agent.localRoot, ".SSH", "x"))).status).toBe(403);
    const names = ((await (await list(agent.localRoot)).json()) as { items: { name: string }[] }).items.map((i) => i.name);
    expect(names).not.toContain(".SSH");
  });

  it("a fresh root has the synthetic seed files and the data folder", async () => {
    const r = await list(join(agent.localRoot, "Documents"));
    expect(r.status).toBe(200);
    expect((await list(agent.dataDir)).status).toBe(403);
  });
});
