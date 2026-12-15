// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BASE_PATH } from "../src/netting/contract";
import { FAKE_SUGGESTED_TAGS, fakeAiText, startFakeClaude, tighten, type FakeClaude } from "./fake-ai";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { ACTIONS_FIXTURE_CHECK } from "./t10-fixtures";

// T10 (Lydia): the fake AI and the additions to the fake Netting server, as test support. Green from the start: they define what the fakes do so the other T10
// tests can rely on it (test/T10-CONTRACT.md "The fakes").
let host: FakeNetting;
let claude: FakeClaude;
beforeEach(async () => {
  host = await startFakeNetting();
  claude = await startFakeClaude({ key: "FAKE-KEY-FOR-THE-FAKE-TESTS" });
});
afterEach(async () => {
  await host.stop().catch(() => undefined);
  await claude.stop().catch(() => undefined);
});
const coreRun = (body: unknown, token = host.token) =>
  fetch(`${host.url.replace(BASE_PATH, "")}${BASE_PATH}/ai/run`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const claudeRun = (body: unknown, key = claude.key) => fetch(`${claude.url}/ai/run`, { method: "POST", headers: { "x-api-key": key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const REQ = { action: "summarize", noteId: "n1", input: "one two three four five six seven eight" } as const;

describe("fakeAiText", () => {
  it("is a pure function of the request, one answer per action", () => {
    expect(fakeAiText(REQ)).toBe("FAKE-AI summary of n1: one two three four five six.");
    expect(fakeAiText({ ...REQ, action: "extract-actions" })).toContain("- [ ] Reset side guide to 11-1/4 in at roller 14");
    expect(fakeAiText({ ...REQ, action: "suggest" })).toBe(`Title: FAKE-AI title for n1\nTags: ${FAKE_SUGGESTED_TAGS.map((t) => `#${t}`).join(" ")}`);
    expect(fakeAiText({ ...REQ, action: "condense-frag" })).toMatch(/^## Context\n.*\n\n## What was found\n.*\n\n## Decisions\n.*\n\n## Actions\n/s);
    expect(fakeAiText({ ...REQ, action: "distill-selection", selection: "The guide steps in about three eighths of an inch" })).toBe("The guide steps in.");
    expect(tighten("a, b, c, d, e")).toBe("a, b, c, d.");
  });
  it("a selection is what the answer is about when there is one", () => {
    expect(fakeAiText({ ...REQ, selection: "alpha beta" })).toBe("FAKE-AI summary of n1: alpha beta.");
  });
});

describe("POST /ai/run on the fake core", () => {
  it("streams the text, logs the body and needs the Bearer token", async () => {
    const r = await coreRun(REQ);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe(fakeAiText(REQ));
    expect(host.aiRequests().map((x) => x.body)).toEqual([REQ]);
    expect((await coreRun(REQ, "wrong")).status).toBe(401);
    expect(host.aiRequests()).toHaveLength(1);
    host.clearAiRequests();
    expect(host.aiRequests()).toEqual([]);
  });
  it("setAiStatus makes it fail; setAiDelay makes it late", async () => {
    host.setAiStatus(500);
    expect((await coreRun(REQ)).status).toBe(500);
    host.setAiStatus(0);
    host.setAiDelay(120);
    const t0 = Date.now();
    await (await coreRun(REQ)).text();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(100);
  });
});

describe("the fake Claude endpoint", () => {
  it("answers the same text for the same body, wants its key in x-api-key, logs every request", async () => {
    const r = await claudeRun(REQ);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe(fakeAiText(REQ));
    expect((await claudeRun(REQ, "wrong")).status).toBe(401);
    expect(claude.requests().map((x) => [x.body, x.credential])).toEqual([[REQ, claude.key], [REQ, "wrong"]]);
  });
  it("setStatus, setDown and setDelay", async () => {
    claude.setStatus(503);
    expect((await claudeRun(REQ)).status).toBe(503);
    claude.setStatus(0);
    claude.setDown(true);
    await expect(claudeRun(REQ)).rejects.toThrow();
    claude.setDown(false);
    expect((await claudeRun(REQ)).status).toBe(200);
  });
});

describe("redirects (review r1 should-fix 4)", () => {
  it("the fake core and the fake Claude answer a redirect with a Location and log the request", async () => {
    host.setAiRedirect("http://127.0.0.1:9/ai/run", 307);
    const r = await coreRun(REQ).catch(() => null);
    expect(r).toBeNull(); // fetch follows the redirect to a closed port and fails: the redirect was sent
    expect(host.aiRequests()).toHaveLength(1);
    host.setAiRedirect(null);
    claude.setRedirect("http://127.0.0.1:9/ai/run");
    await claudeRun(REQ).catch(() => null);
    expect(claude.requests()).toHaveLength(1);
    claude.setRedirect(null);
    expect((await claudeRun(REQ)).status).toBe(200);
  });
});

describe("fixtures", () => {
  it("the suggested tags the fake offers are seven, so the app has to cut", () => {
    expect(FAKE_SUGGESTED_TAGS).toHaveLength(7);
    expect(ACTIONS_FIXTURE_CHECK).toBe(true);
  });
});
