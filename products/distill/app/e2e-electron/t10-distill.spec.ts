// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startFakeClaude, type FakeClaude } from "../test/fake-ai";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { treeHash } from "../test/t3-helpers";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "../test/t4-fixtures";
import { bodyOf } from "../test/t5-fixtures";
import { CLAUDE_ACCOUNT, ENABLED, ENABLED_ID, ENABLED_TEXT, MANUAL, MANUAL_ID, PLAN_A, PLAN_A_TEXT, T10_CLAUDE_KEY, fakeAiText, lineOf, t10Local, unstamped } from "../test/t10-fixtures";
import { DEFAULTS, clone } from "../test/t14-fixtures";
import { launch } from "./launch";

// T10 acceptance (Lydia, before the code): Distill actions and AI in the real app (`xvfb-run -a pnpm e2e:electron`): a real temp Local library, a Shared library on the
// fake Netting server (which serves `POST /ai/run`) and the fake Claude endpoint over HTTP on loopback, with the Claude key in the fake credential file. The disk and the
// two fakes' logs are the judges: which service got the request, what the note file looks like. The host reaches the app through DISTILL_NETTING_URL / _TOKEN, Claude
// through DISTILL_CLAUDE_URL, the key through DISTILL_FAKE_CREDENTIALS_FILE (all unpackaged, DISTILL_E2E=1 only, loopback only). Neither the token nor the key ever reaches
// the page. No real AI, no real network. Contract: test/T10-CONTRACT.md. The browser spec (e2e/t10-distill.spec.ts) covers the UI in depth.
test.describe.configure({ timeout: 120_000 });

interface Tab { id: string; path: string | null; dirty: boolean }
interface State { tabs: Tab[]; activeTab: string | null; ai: { mode: string; busy: boolean; entries: number } }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const right = (page: Page) => page.locator('[data-col="right"]');
const bar = (page: Page) => page.getByTestId("editor-toolbar");
const btn = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
const item = (page: Page, lib: string, path: string) => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");
const folderRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("folder-row");
const dmenu = (page: Page) => page.getByTestId("distill-menu");
const entries = (page: Page) => right(page).getByTestId("ai-entry");
const aiNotesOf = (p: string) => p.replace(/\.md$/i, ".assets/ai-notes.md");

interface Ctx {
  page: Page;
  root: string;
  host: FakeNetting | null;
  claude: FakeClaude | null;
  errors: string[];
  disk: (p: string) => string | null;
}
interface Opts {
  host?: boolean;
  /** A fake Claude endpoint is configured (DISTILL_CLAUDE_URL) and Settings has the connection on with the key in the credential file. */
  claude?: boolean;
  /** Settings say the connection is on but the credential file has no key. */
  noKey?: boolean;
}

async function withApp(opts: Opts, body: (c: Ctx) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t10-e2e-")));
  const root = join(home, LOCAL.name);
  for (const [p, v] of Object.entries({ ...localFiles(), ...t10Local() })) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  const host = opts.host ? await startFakeNetting() : null;
  if (host) for (const [p, v] of Object.entries(sharedFiles())) host.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
  const claude = opts.claude ? await startFakeClaude({ key: T10_CLAUDE_KEY }) : null;
  const userData = join(home, "user-data");
  mkdirSync(userData, { recursive: true });
  const creds = join(home, "creds");
  mkdirSync(creds, { recursive: true });
  const env: Record<string, string> = { DISTILL_PC_NAME: "pc-1", DISTILL_FAKE_CREDENTIALS_FILE: join(creds, "fake-credentials.json") };
  if (host) Object.assign(env, { DISTILL_NETTING_URL: host.url, DISTILL_NETTING_TOKEN: host.token });
  if (claude) {
    env.DISTILL_CLAUDE_URL = claude.url;
    const settings = clone(DEFAULTS) as Record<string, unknown>;
    settings.claudeConnection = { enabled: true };
    writeFileSync(join(userData, "settings.json"), JSON.stringify(settings));
    if (!opts.noKey) writeFileSync(env.DISTILL_FAKE_CREDENTIALS_FILE, JSON.stringify({ [CLAUDE_ACCOUNT]: T10_CLAUDE_KEY }));
  }
  writeFileSync(
    join(userData, "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false },
        { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false },
      ],
    }),
  );
  const errors: string[] = [];
  const session = await launch({ home, env });
  try {
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    const want = opts.host ? "core" : opts.claude && !opts.noKey ? "claude" : "none";
    await expect.poll(async () => (await state(page)).ai.mode, { timeout: 15000 }).toBe(want);
    await body({ page, root, host, claude, errors, disk: (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null) });
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session.close();
    await host?.stop().catch(() => undefined);
    await claude?.stop().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
}

async function openNote(page: Page, lib: string, path: string) {
  const parts = path.split("/").slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const f = parts.slice(0, i).join("/");
    if ((await item(page, lib, f).getAttribute("aria-expanded")) === "false") await folderRow(page, lib, f).click();
  }
  await noteRow(page, lib, path).click();
  await expect
    .poll(async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)?.path;
    })
    .toBe(path);
  await expect(editor(page)).toBeVisible();
}
async function runAction(page: Page, name: string) {
  await btn(page, "Distill").click();
  await expect(dmenu(page)).toBeVisible();
  await dmenu(page).getByRole("menuitem", { name, exact: true }).click();
}
const until = async <T>(fn: () => T | null | undefined | false, ms = 10000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
};
const noAiIn = async (c: Ctx) => {
  expect(c.host?.aiRequests() ?? []).toEqual([]);
  expect(c.claude?.requests() ?? []).toEqual([]);
};
const bodyText = (page: Page) => page.evaluate(() => document.documentElement.outerHTML + "\n" + document.body.innerText + "\n" + JSON.stringify((window as unknown as Hooked).__distill!.state!()));

test("[T10-1] no host and no Claude: no AI anywhere in the UI; Outline, Collect actions and Collect highlights work on real files and their links open the source line", async () => {
  await withApp({}, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, PLAN_A);
    await expect(right(page).locator('[data-testid="section-header"][data-section="ai-notes"]')).toHaveCount(0);
    await btn(page, "Distill").click();
    await expect(dmenu(page).getByRole("menuitem")).toHaveCount(3);
    await expect(page.getByTestId("distill-hint")).toHaveText("Turn on an AI service in Settings to Summarize and Extract.");
    await dmenu(page).getByRole("menuitem", { name: "Collect actions", exact: true }).click();
    await page.getByTestId("collect-run").click();
    const made = "Tasks/Actions from Plan A.md";
    await until(() => c.disk(made));
    expect(bodyOf(c.disk(made)!)).toBe(
      `# Actions from Plan A\n\n- [ ] Order UHMW strip — [[Plan A#L${lineOf(PLAN_A_TEXT, "Order UHMW")}]]\n- [ ] Call the shop #urgent — [[Plan A#L${lineOf(PLAN_A_TEXT, "Call the shop")}]]\n`,
    );
    expect(c.disk(PLAN_A)).toBe(PLAN_A_TEXT);
    await editor(page).locator("[data-wikilink]").nth(1).click();
    await expect.poll(async () => {
      const s = await state(page);
      return s.tabs.find((t) => t.id === s.activeTab)?.path;
    }).toBe(PLAN_A);
    await expect.poll(() => page.evaluate(() => (getSelection()?.anchorNode?.parentElement?.closest(".cm-line")?.textContent ?? ""))).toContain("Call the shop");
    await openNote(page, LOCAL.id, "Notes/Reading.md");
    await runAction(page, "Collect highlights");
    await until(() => c.disk("Notes/Highlights from Reading.md"));
    expect(bodyOf(c.disk("Notes/Highlights from Reading.md")!)).toContain("- ==guide steps in 3/8 in== — [[Reading#L");
    await openNote(page, LOCAL.id, ENABLED);
    await runAction(page, "Outline");
    await expect(right(page).locator('[data-testid="section-header"][data-section="outline"]')).toHaveAttribute("aria-expanded", "true");
  });
});

test("[T10-2][T10-3] host present: every request goes to the fake core only, a manual note's file stays byte-identical, the output is in .assets/ai-notes.md, no key or token in the page", async () => {
  await withApp({ host: true, claude: true }, async (c) => {
    const { page, host, claude } = c;
    await openNote(page, LOCAL.id, MANUAL);
    const treeBefore = treeHash(c.root);
    const noteBefore = c.disk(MANUAL)!;
    await expect(page.getByTestId("editor-toolbar")).toBeVisible();
    await btn(page, "Distill").click();
    await expect(page.getByTestId("distill-service")).toContainText("Sends to Netting core");
    await page.keyboard.press("Escape");
    for (const name of ["Summarize", "Extract actions", "Suggest title and tags"]) await runAction(page, name);
    await expect(entries(page)).toHaveCount(3);
    const req = { noteId: MANUAL_ID, input: bodyOf(noteBefore) };
    expect(host!.aiRequests().map((r) => r.body)).toEqual([
      { action: "summarize", ...req },
      { action: "extract-actions", ...req },
      { action: "suggest", ...req },
    ]);
    expect(claude!.requests()).toEqual([]);
    expect(c.disk(MANUAL)).toBe(noteBefore);
    expect((await state(page)).tabs.find((t) => t.path === MANUAL)!.dirty).toBe(false);
    const file = c.disk(aiNotesOf(MANUAL))!;
    expect(file).toContain(`## Summarize · Netting core · `);
    expect(file).toContain(fakeAiText({ action: "summarize", ...req }));
    expect(file.indexOf("## Suggest title and tags")).toBeLessThan(file.indexOf("## Extract actions"));
    expect(file.indexOf("## Extract actions")).toBeLessThan(file.indexOf("## Summarize"));
    // Nothing else on disk changed: the tree differs by the one new file only.
    expect(treeHash(c.root)).not.toBe(treeBefore);
    rmSync(join(c.root, "Line 3 guides.assets"), { recursive: true });
    expect(treeHash(c.root)).toBe(treeBefore);
    const dom = await bodyText(page);
    expect(dom).not.toContain(T10_CLAUDE_KEY);
    expect(dom).not.toContain(host!.token);
  });
});

test("[T10-2][T10-3] offline with Claude set: every request goes to the fake Claude only, with the key from the credential store; the fake core gets nothing", async () => {
  await withApp({ claude: true }, async (c) => {
    const { page, host, claude } = c;
    expect(host).toBeNull();
    await openNote(page, LOCAL.id, MANUAL);
    const noteBefore = c.disk(MANUAL)!;
    await btn(page, "Distill").click();
    await expect(page.getByTestId("distill-service")).toContainText("Sends to Claude");
    await page.keyboard.press("Escape");
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    expect(claude!.requests().map((r) => [r.body, r.credential])).toEqual([[{ action: "summarize", noteId: MANUAL_ID, input: bodyOf(noteBefore) }, T10_CLAUDE_KEY]]);
    expect(c.disk(MANUAL)).toBe(noteBefore);
    expect(c.disk(aiNotesOf(MANUAL))).toContain("## Summarize · Claude · ");
    await expect(entries(page).first()).toHaveAttribute("data-service", "claude");
    expect(await bodyText(page)).not.toContain(T10_CLAUDE_KEY);
  });
});

test("[T10-2] a connection that is switched on but has no key counts as none; the host going away mid-session moves requests to Claude within 6 s, and back", async () => {
  await withApp({ claude: true, noKey: true }, async (c) => {
    await openNote(c.page, LOCAL.id, MANUAL);
    await expect(c.page.locator('[data-testid="section-header"][data-section="ai-notes"]')).toHaveCount(0);
    await noAiIn(c);
  });
  await withApp({ host: true, claude: true }, async (c) => {
    const { page, host, claude } = c;
    await openNote(page, LOCAL.id, MANUAL);
    await host!.stop();
    await expect.poll(async () => (await state(page)).ai.mode, { timeout: 12000 }).toBe("claude");
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    expect(claude!.requests()).toHaveLength(1);
    expect(host!.aiRequests()).toEqual([]);
    await host!.start();
    await expect.poll(async () => (await state(page)).ai.mode, { timeout: 15000 }).toBe("core");
    await runAction(page, "Extract actions");
    await expect(entries(page)).toHaveCount(2);
    expect(host!.aiRequests()).toHaveLength(1);
    expect(claude!.requests()).toHaveLength(1);
  });
});

test("[T10-4] AI-enabled note: the action leaves the file as it was; Insert into note writes the marked callout to the real file", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, ENABLED);
    await runAction(page, "Summarize");
    await expect(entries(page)).toHaveCount(1);
    await page.waitForTimeout(1500);
    expect(c.disk(ENABLED)).toBe(ENABLED_TEXT);
    const m = /## Summarize · (Netting core) · (\d{4}-\d\d-\d\d \d\d:\d\d)\n\n(.+)\n/.exec(c.disk(aiNotesOf(ENABLED))!);
    expect(m).not.toBeNull();
    expect(m![3]).toBe(fakeAiText({ action: "summarize", noteId: ENABLED_ID, input: bodyOf(ENABLED_TEXT) }));
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await entries(page).first().getByTestId("ai-insert").click();
    await until(() => c.disk(ENABLED) !== ENABLED_TEXT);
    await until(() => c.disk(ENABLED)!.endsWith("\n"));
    expect(unstamped(c.disk(ENABLED)!)).toBe(`${unstamped(ENABLED_TEXT)}> [!ai] Summarize · Netting core · ${m![2]}\n> ${m![3]}\n`);
    // T5's save stamped `updated` / `created` only: the id is the one the note had, no distill-old-id.
    expect(c.disk(ENABLED)).toContain(`id: ${ENABLED_ID}\n`);
    expect(c.disk(ENABLED)).not.toContain("distill-old-id");
  });
});

test("[T10-5] no AI request without a user action: start, open, edit, save, idle, switch tabs and open the menu send nothing to either service", async () => {
  await withApp({ host: true, claude: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, MANUAL);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("An edit. ");
    await until(() => c.disk(MANUAL)?.includes("An edit."));
    await openNote(page, LOCAL.id, ENABLED);
    await btn(page, "Distill").click();
    await expect(dmenu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(6000); // longer than one status poll (4 s)
    await noAiIn(c);
  });
});

test("[T10-6] the write gate in the real store: an AI-origin write to a manual note's body is refused and the file is untouched; the same write to the AI-enabled note and to ai-notes.md is accepted", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, MANUAL);
    const noteBefore = c.disk(MANUAL)!;
    const attempt = (lib: string, path: string, text: string, origin: string | undefined) =>
      page.evaluate(
        async (a) => {
          const d = (window as unknown as { distill: { store: { read(l: string, p: string): Promise<{ rev: string }>; write(...x: unknown[]): Promise<unknown>; create(...x: unknown[]): Promise<unknown> } } }).distill;
          const bytes = new TextEncoder().encode(a.text);
          try {
            if (a.path.endsWith("ai-notes.md")) return { ok: true, v: await d.store.create(a.lib, a.path, bytes, { origin: a.origin }) };
            const { rev } = await d.store.read(a.lib, a.path);
            return { ok: true, v: await d.store.write(a.lib, a.path, bytes, a.origin ? { baseRev: rev, origin: a.origin } : { baseRev: rev }) };
          } catch (e) {
            return { ok: false, error: String((e as Error).message) };
          }
        },
        { lib, path, text, origin },
      );
    const refused = await attempt(LOCAL.id, MANUAL, noteBefore + "AI wrote this.\n", "ai");
    expect(refused.ok).toBe(false);
    expect((refused as { error: string }).error).toMatch(/ai-manual/);
    expect(c.disk(MANUAL)).toBe(noteBefore);
    const okAssets = await attempt(LOCAL.id, aiNotesOf(MANUAL), "x\n", "ai");
    expect(okAssets.ok).toBe(true);
    expect(c.disk(aiNotesOf(MANUAL))).toBe("x\n");
    const okEnabled = await attempt(LOCAL.id, ENABLED, ENABLED_TEXT + "> [!ai] x\n", "ai");
    expect(okEnabled.ok).toBe(true);
    expect(c.disk(ENABLED)).toBe(ENABLED_TEXT + "> [!ai] x\n");
    const user = await attempt(LOCAL.id, MANUAL, noteBefore + "mine\n", undefined);
    expect(user.ok).toBe(true);
    expect(c.disk(MANUAL)).toBe(noteBefore + "mine\n");
  });
});

test("[review r1 should-fix 5] a change to ai-notes.md made on the real disk by another program shows in the open AI notes list, with no request and no write by the app", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, MANUAL);
    await right(page).locator('[data-testid="section-header"][data-section="ai-notes"]').click();
    await expect(page.getByTestId("ai-notes-empty")).toBeVisible();
    const file = join(c.root, aiNotesOf(MANUAL));
    mkdirSync(dirname(file), { recursive: true });
    const entry = (label: string, text: string, time: string) => `<!-- ai-note -->\n## ${label} · Netting core · ${time}\n\n${text}\n`;
    writeFileSync(file, entry("Summarize", "First, from outside.", "2026-12-10 09:00"));
    await expect(entries(page)).toHaveCount(1, { timeout: 10000 });
    await expect(entries(page).first().getByTestId("ai-entry-text")).toHaveText("First, from outside.");
    writeFileSync(file, entry("Extract actions", "- [ ] Second, from outside", "2026-12-11 10:00") + "\n" + entry("Summarize", "First, from outside.", "2026-12-10 09:00"));
    await expect(entries(page)).toHaveCount(2, { timeout: 10000 });
    await expect(entries(page).first()).toHaveAttribute("data-action", "extract-actions");
    expect(c.disk(aiNotesOf(MANUAL))).toContain("Second, from outside"); // the app did not write the file back differently
    expect(c.host!.aiRequests()).toEqual([]);
  });
});
