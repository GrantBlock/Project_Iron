// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, afterEach } from "vitest";
import { createAgent } from "../src/server";

let agent: ReturnType<typeof createAgent> | undefined;
afterEach(async () => { await agent?.close(); agent = undefined; });

describe("agent status", () => {
  it("binds 127.0.0.1 and reports status", async () => {
    agent = createAgent({ port: 0, coreUrl: "http://127.0.0.1:1" });
    const { url } = await agent.listen();
    expect(url.startsWith("http://127.0.0.1:")).toBe(true);
    const res = await fetch(url + "/api/v1/agent/status");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe("string");
    expect(["unknown", "reachable", "unreachable"]).toContain(body.core);
  });
});
