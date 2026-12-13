// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { start as startAgent } from "../test/fakes/fakeAgent";
import { start as startCore } from "../test/fakes/fakeCore";
import { mkClip } from "../e2e/t6-helpers";
import { CODE_RE, MIB, agentApi, field, fill, hooked, openSettings, saveOk, secretShapes, synthKeys } from "../e2e/t9-helpers";
import { launch } from "./launch";

// T9 acceptance (Lydia, written before the code), Electron (`xvfb-run -a pnpm e2e:electron`). Contract: test/T9-CONTRACT.md.
// Settings go through window.jolt.settings to settings.json in the user-data folder (<home>/user-data/settings.json), the main
// process pushes limits and the denylist to the Agent, and an address change reconnects the main process's Agent client.
// The fakes are the in-process ones (JOLT_FAKES=1, `__joltMain.fakes`); a second Agent for the address test is started here.

type Fake = { url: string; port: number; stop(): Promise<void>; start(): Promise<void>; capture?(clip: unknown, blob?: Uint8Array): unknown };
type Main = { fakes: { core: Fake; agent: Fake } };

const connected = (page: Page, want = "connected", timeout = 10_000) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", want, { timeout });

async function begin(home?: string) {
  const l = await launch({ env: { JOLT_FAKES: "1" }, home });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  const urls = await l.app.evaluate(() => {
    const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
    return { core: f.core.url, agent: f.agent.url };
  });
  return { ...l, page, urls, api: agentApi(urls.agent), file: join(l.home, "user-data", "settings.json") };
}
const readFile = (file: string) => readFileSync(file, "utf8");
const readJson = (file: string) => JSON.parse(readFile(file)) as Record<string, unknown>;
const addr = (url: string) => url.replace("http://", "");

test("settings.json is written with the defaults at the first start; no localStorage copy of the settings", async () => {
  const { page, file, close } = await begin();
  try {
    await expect.poll(() => existsSync(file)).toBe(true);
    expect(readJson(file)).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 10, maxMb: 250 });
    await openSettings(page);
    await expect(field(page, "settings-history-size")).toHaveValue("10");
    await expect(field(page, "settings-size-limit")).toHaveValue("250");
    expect(await page.evaluate(() => localStorage.getItem("jolt.settings"))).toBeNull();
  } finally {
    await close();
  }
});

test("values persist across a restart (same user-data folder), and the saved limits reach the new fake Agent", async () => {
  const first = await begin();
  const home = first.home;
  try {
    await openSettings(first.page);
    await fill(first.page, "settings-history-size", "7");
    await fill(first.page, "settings-size-limit", "120");
    await saveOk(first.page);
    expect(readJson(first.file)).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 7, maxMb: 120 });
    await expect.poll(() => first.api.clipLimits()).toEqual({ historyMax: 7, maxBytes: 120 * MIB });
    // the clamps hold in the file as well
    await fill(first.page, "settings-history-size", "40");
    await fill(first.page, "settings-size-limit", "5");
    await saveOk(first.page);
    expect(readJson(first.file)).toMatchObject({ historyMax: 15, maxMb: 50 });
    await fill(first.page, "settings-history-size", "7");
    await fill(first.page, "settings-size-limit", "120");
    await saveOk(first.page);
  } finally {
    await first.close({ keep: true });
  }
  const second = await begin(home);
  try {
    await openSettings(second.page);
    await expect(field(second.page, "settings-history-size")).toHaveValue("7");
    await expect(field(second.page, "settings-size-limit")).toHaveValue("120");
    // the address in use is the new fake Agent's, and the saved default address was kept in the file
    await expect(field(second.page, "settings-agent-address")).toHaveValue(addr(second.urls.agent));
    expect(readJson(second.file)).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 7, maxMb: 120 });
    // a fresh fake Agent starts with the defaults; the app pushes what the user saved, within 5 s
    await expect.poll(() => second.api.clipLimits(), { timeout: 5000 }).toEqual({ historyMax: 7, maxBytes: 120 * MIB });
  } finally {
    await second.close();
  }
});

test("a profile that never saved sends nothing to the Agent", async () => {
  const { page, api, close } = await begin();
  try {
    await openSettings(page);
    await page.waitForTimeout(3000);
    expect(await api.clipLimits()).toEqual({ historyMax: 10, maxBytes: 250 * MIB });
  } finally {
    await close();
  }
});

test("settings.json never contains the enrolment code, an app token or a key-shaped string", async () => {
  const { app, page, api, file, home, close } = await begin();
  try {
    await openSettings(page);
    const code = ((await field(page, "settings-enrol-code").textContent()) ?? "").trim();
    expect(code).toMatch(CODE_RE);
    expect(code).toBe((await api.enrolCode()).code);
    const token = await api.register("frag");
    const keys = synthKeys();
    await fill(page, "settings-history-size", "8");
    await saveOk(page);
    // whatever a page (or a bug) hands to the bridge, only the three known fields get through
    const answer = await page.evaluate(
      async (extra) => {
        const j = (window as unknown as { jolt: { settings: { get(): Promise<unknown>; save(v: unknown): Promise<unknown> } } }).jolt.settings;
        const saved = await j.save({ agentAddress: "127.0.0.1:3800", historyMax: 9, maxMb: 100, ...extra, nested: { ...extra } });
        return { saved, got: await j.get() };
      },
      { code, enrolmentCode: code, token, appToken: token, deviceKey: keys.long, github: keys.github, aws: keys.aws, pem: keys.pem },
    );
    for (const v of [answer.saved, answer.got]) expect(Object.keys(v as object).sort()).toEqual(["agentAddress", "historyMax", "maxMb"]);
    const text = readFile(file);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["agentAddress", "historyMax", "maxMb"]);
    for (const secret of [code, code.replace("-", ""), token, keys.long, keys.github, keys.aws, keys.pem]) expect(text).not.toContain(secret);
    expect(secretShapes(text)).toEqual([]);
    // no other JSON in the user-data folder holds them either; not the page's storage, not the hook
    const dir = join(home, "user-data");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const t = readFile(join(dir, f));
      for (const secret of [code, token, keys.long, keys.github]) expect(t, f).not.toContain(secret);
    }
    const page_ = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie + JSON.stringify((window as unknown as { __jolt: { state(): unknown } }).__jolt.state()));
    expect(page_).not.toContain(code);
    // and the main process's own log of the page's IPC does not carry the code
    const mainSees = await app.evaluate(() => JSON.stringify(Object.keys((globalThis as unknown as { __joltMain: object }).__joltMain)));
    expect(mainSees).not.toContain(code);
  } finally {
    await close();
  }
});

test("a corrupt settings.json at start: defaults are shown, the app runs, the file is rewritten by the next Save", async () => {
  const first = await begin();
  const home = first.home;
  const file = first.file;
  await first.close({ keep: true });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, "{ not json");
  const second = await begin(home);
  try {
    await openSettings(second.page);
    await expect(field(second.page, "settings-history-size")).toHaveValue("10");
    expect(readFile(file)).toBe("{ not json");
    await fill(second.page, "settings-history-size", "6");
    await saveOk(second.page);
    expect(readJson(file)).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 6, maxMb: 250 });
  } finally {
    await second.close();
  }
});

test("enrolment: the code shows, Enrolled follows the Agent, the code is gone once enrolled", async () => {
  const { page, api, close } = await begin();
  try {
    await openSettings(page);
    await expect(field(page, "settings-enrolled")).toHaveAttribute("data-enrolled", "false");
    const first = ((await field(page, "settings-enrol-code").textContent()) ?? "").trim();
    await page.getByTestId("enrol-new-code").click();
    await expect.poll(async () => ((await field(page, "settings-enrol-code").textContent()) ?? "").trim()).not.toBe(first);
    await api.setEnrolled(true);
    await expect(field(page, "settings-enrolled")).toHaveAttribute("data-enrolled", "true", { timeout: 5000 });
    await expect(field(page, "settings-enrol-code")).toHaveCount(0);
  } finally {
    await close();
  }
});

test("changing the Agent address reconnects the pill to a second fake Agent within 5 s; a refused address changes nothing", async () => {
  const { app, page, file, close } = await begin();
  const core2 = await startCore({});
  const agent2 = await startAgent({ coreUrl: core2.url });
  try {
    await openSettings(page);
    await expect(field(page, "settings-core-address")).toHaveText(addr(await app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.core.url)));
    await expect(field(page, "settings-core-address")).not.toBeEditable();
    // a refused address: message, file and connection untouched
    await fill(page, "settings-agent-address", "192.168.1.5:3800");
    await page.getByTestId("settings-save").click();
    await expect(field(page, "settings-error-agent")).toBeVisible();
    expect(readJson(file).agentAddress).toBe("127.0.0.1:3800");
    await connected(page);
    // the first Agent goes away; the pill follows; then the address is switched to the second one
    await app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.agent.stop());
    await connected(page, "unreachable", 5000);
    await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "unreachable");
    await expect(field(page, "settings-core-address")).toHaveText(/^\s*—\s*$/);
    await fill(page, "settings-history-size", "6");
    await fill(page, "settings-agent-address", addr(agent2.url));
    await saveOk(page);
    await connected(page, "connected", 5000);
    await expect(field(page, "settings-netting-status")).toHaveAttribute("data-state", "connected");
    await expect(field(page, "settings-core-address")).toHaveText(addr(core2.url));
    await expect(field(page, "settings-agent-address")).toHaveValue(addr(agent2.url));
    expect(readJson(file)).toEqual({ agentAddress: addr(agent2.url), historyMax: 6, maxMb: 250 });
    // everything now talks to the second Agent: the saved limits and a denylist change land there
    const api2 = agentApi(agent2.url);
    await expect.poll(() => api2.clipLimits(), { timeout: 5000 }).toEqual({ historyMax: 6, maxBytes: 250 * MIB });
    await fill(page, "denylist-input", "t9-second-agent.exe");
    await page.getByTestId("denylist-add").click();
    await saveOk(page);
    await expect.poll(async () => (await api2.filter()).denylist).toContain("t9-second-agent.exe");
    // a clip captured on the second Agent shows in the panel
    await agent2.capture(mkClip({ id: "t9-on-second", content: "t9 second agent clip" }) as never);
    await expect(page.locator('[data-testid="clip-row"][data-clip-id="t9-on-second"]')).toBeVisible({ timeout: 5000 });
  } finally {
    await agent2.stop();
    await core2.stop();
    await close();
  }
});

test("the history size makes the fake Agent keep only N clips (existing ones at once, later captures too)", async () => {
  const { app, page, api, close } = await begin();
  try {
    const capture = (clip: unknown) =>
      app.evaluate(async (_e, c) => {
        await (globalThis as unknown as { __joltMain: { fakes: { agent: { capture(c: unknown): Promise<unknown> } } } }).__joltMain.fakes.agent.capture(c);
      }, clip);
    for (let i = 0; i < 9; i++) await capture(mkClip({ id: `t9-e-${i}`, ageMin: 30 - i, content: `t9 entry ${i}` }));
    await openSettings(page);
    await expect.poll(async () => ((await page.evaluate(() => (window as unknown as { __jolt: { state(): { clips: { count: number } } } }).__jolt.state())).clips.count)).toBe(9);
    await fill(page, "settings-history-size", "5");
    await saveOk(page);
    await expect.poll(async () => (await api.clips()).length).toBe(5);
    expect((await api.clips()).map((c) => c.id)).toEqual(["t9-e-8", "t9-e-7", "t9-e-6", "t9-e-5", "t9-e-4"]);
    await expect.poll(async () => ((await page.evaluate(() => (window as unknown as { __jolt: { state(): { clips: { count: number } } } }).__jolt.state())).clips.count)).toBe(5);
    await capture(mkClip({ id: "t9-e-new", ageMin: 0, content: "t9 newest" }));
    await expect.poll(async () => (await api.clips()).length).toBe(5);
    expect((await api.clips())[0]?.id).toBe("t9-e-new");
    // a bigger size does not bring clips back, and room for more is used
    await fill(page, "settings-history-size", "8");
    await saveOk(page);
    await expect.poll(() => api.clipLimits()).toMatchObject({ historyMax: 8 });
    expect(await api.clips()).toHaveLength(5);
  } finally {
    await close();
  }
});

test("the size limit reaches the Agent in bytes; the denylist change reaches the Agent and keeps its extra patterns", async () => {
  const { page, api, close } = await begin();
  try {
    const before = await api.filter();
    await api.putFilter({ ...before, extraPatterns: ["t9-extra-pattern"] });
    await page.reload(); // the list is read when Settings opens
    await hooked(page);
    await openSettings(page);
    await fill(page, "settings-size-limit", "64");
    await fill(page, "denylist-input", "t9-electron-tool.exe");
    await page.getByTestId("denylist-add").click();
    await saveOk(page);
    await expect.poll(() => api.clipLimits()).toEqual({ historyMax: 10, maxBytes: 64 * MIB });
    await expect.poll(async () => (await api.filter()).denylist).toContain("t9-electron-tool.exe");
    const f = await api.filter();
    expect(f.extraPatterns).toEqual(["t9-extra-pattern"]);
    for (const n of before.denylist) expect(f.denylist).toContain(n);
    await page.locator('[data-testid="denylist-item"][data-name="t9-electron-tool.exe"]').getByTestId("denylist-remove").click();
    await saveOk(page);
    await expect.poll(async () => (await api.filter()).denylist).not.toContain("t9-electron-tool.exe");
  } finally {
    await close();
  }
});

// Review r1 (Farengar), required change 3 / Planner (A): one Save changes the address to a second Agent AND edits the denylist.
// The draft was read from the first Agent, so it is not sent anywhere; the list reloads from the second Agent.
test("one Save with a new address and a denylist edit: the second Agent's own list is not replaced, Settings shows it", async () => {
  const { page, api, file, close } = await begin();
  const core2 = await startCore({});
  const agent2 = await startAgent({ coreUrl: core2.url });
  try {
    const api2 = agentApi(agent2.url);
    const own2 = [...(await api2.filter()).denylist, "t9-second-own.exe"];
    await api2.putFilter({ denylist: own2, extraPatterns: [] });
    const first = await api.filter();
    await api.putFilter({ ...first, denylist: [...first.denylist, "t9-first-only.exe"] });
    await page.reload();
    await hooked(page);
    await openSettings(page);
    await expect(page.locator('[data-testid="denylist-item"][data-name="t9-first-only.exe"]')).toHaveCount(1);
    await fill(page, "denylist-input", "t9-draft.exe");
    await page.getByTestId("denylist-add").click();
    await fill(page, "settings-agent-address", addr(agent2.url));
    await saveOk(page);
    await connected(page, "connected", 5000);
    await expect(field(page, "settings-agent-address")).toHaveValue(addr(agent2.url));
    expect(readJson(file).agentAddress).toBe(addr(agent2.url));
    // the list on screen is the second Agent's own
    const names = () => page.getByTestId("denylist-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
    await expect.poll(names, { timeout: 5000 }).toEqual(own2);
    // neither the draft nor the first Agent's extra entry reached the second Agent, and the first Agent was not written
    await page.waitForTimeout(1500);
    expect((await api2.filter()).denylist).toEqual(own2);
    expect((await api.filter()).denylist).toContain("t9-first-only.exe");
    expect((await api.filter()).denylist).not.toContain("t9-draft.exe");
  } finally {
    await agent2.stop();
    await core2.stop();
    await close();
  }
});
