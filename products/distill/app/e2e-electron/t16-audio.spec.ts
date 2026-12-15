// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "../test/t4-fixtures";
import { bodyOf } from "../test/t5-fixtures";
import { AUDIO_NAME, TRANSCRIPT_MARK } from "../test/t16-fixtures";
import { launch } from "./launch";

// T16 acceptance (Lydia, before the code): the audio recorder in the real app (`xvfb-run -a pnpm e2e:electron`) with Chromium's fake audio device (the probe in the T16 notes:
// Electron records with `--use-fake-device-for-media-stream`; a refused microphone cannot be made here, the browser spec covers it). A real temp Local library and a Shared library
// on the fake Netting host with its fake transcription; the disk and the host are the judges. Contract: test/T16-CONTRACT.md.
test.describe.configure({ timeout: 150_000 });
const MIC_ARGS = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"];

interface Tab { id: string; path: string | null }
interface State { tabs: Tab[]; activeTab: string | null; audio: { available: boolean; recording: boolean; job: string | null; transcribe: boolean } }
type Hooked = { __distill?: { state?: () => State } };
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const editor = (page: Page) => page.getByTestId("editor");
const right = (page: Page) => page.locator('[data-col="right"]');
const mic = (page: Page) => page.getByTestId("editor-toolbar").getByRole("button", { name: "Record audio", exact: true });
const chip = (page: Page) => page.getByTestId("transcribe-chip");
const item = (page: Page, lib: string, path: string) => page.locator(`[data-testid="tree-item"][data-library="${lib}"][data-path="${path}"]`);
const noteRow = (page: Page, lib: string, path: string) => item(page, lib, path).getByTestId("note-row");

interface Ctx { page: Page; root: string; host: FakeNetting | null; errors: string[]; disk: (p: string) => string | null; list: (prefix: string) => string[] }
async function withApp(o: { host: boolean; model?: string | null }, body: (c: Ctx) => Promise<void>) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "distill-t16-e2e-")));
  const root = join(home, LOCAL.name);
  for (const [p, v] of Object.entries(localFiles())) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  const host = o.host ? await startFakeNetting() : null;
  if (host) {
    for (const [p, v] of Object.entries(sharedFiles())) host.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
    host.setJobStepMs(500);
    if (o.model !== undefined) host.setTranscribeModel(o.model);
  }
  mkdirSync(join(home, "user-data"), { recursive: true });
  writeFileSync(join(home, "user-data", "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false }, { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false }] }));
  const env: Record<string, string> = {};
  if (host) Object.assign(env, { DISTILL_NETTING_URL: host.url, DISTILL_NETTING_TOKEN: host.token });
  const errors: string[] = [];
  const session = await launch({ home, env, chromiumArgs: MIC_ARGS });
  try {
    const page = await session.app.firstWindow();
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text()) && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
    await expect(noteRow(page, LOCAL.id, "Index.md")).toBeVisible();
    const walk = (d: string, rel: string, out: string[]) => {
      if (!existsSync(d)) return out;
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(join(d, e.name), r, out);
        else out.push(r);
      }
      return out;
    };
    await body({ page, root, host, errors, disk: (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null), list: (prefix) => walk(root, "", []).filter((p) => p.startsWith(prefix)).sort() });
    expect(errors, "console errors").toEqual([]);
  } finally {
    await session.close();
    await host?.stop().catch(() => undefined);
    rmSync(home, { recursive: true, force: true });
  }
}
async function openNote(page: Page, lib: string, path: string) {
  await noteRow(page, lib, path).click();
  await expect.poll(async () => { const s = await state(page); return s.tabs.find((t) => t.id === s.activeTab)?.path; }).toBe(path);
  await expect(editor(page)).toBeVisible();
}
async function record(page: Page, ms = 1500) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await mic(page).click();
  await expect(page.getByTestId("rec-bar")).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByTestId("rec-stop").click();
  await expect(page.getByTestId("rec-bar")).toHaveCount(0);
}
const until = async <T>(fn: () => T | null | undefined | false, ms = 12000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
};
const hostText = (h: FakeNetting, p: string) => Buffer.from(h.read(p) ?? new Uint8Array()).toString("utf8");

test("[T16-1][T16-3] a Shared manual note on the real app: the recording is uploaded to the host, embedded at the cursor, the job runs, the transcript lands in the AI notes; the body is the old one plus the embed line", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    const host = c.host!;
    await openNote(page, SHARED.id, "Handbook.md");
    await expect(mic(page)).toBeEnabled();
    const before = bodyOf(hostText(host, `${SHARED_ROOT}/Handbook.md`));
    await record(page);
    const file = await until(() => host.list(`${SHARED_ROOT}/Handbook.assets/`).find((p) => AUDIO_NAME.test(p.split("/").pop()!)));
    expect(host.read(file)!.length, "the recording on the host has bytes").toBeGreaterThan(1000);
    const name = file.split("/").pop()!;
    await until(() => hostText(host, `${SHARED_ROOT}/Handbook.md`).includes(`![[${name}]]`));
    expect(bodyOf(hostText(host, `${SHARED_ROOT}/Handbook.md`))).toBe(`${before}![[${name}]]`);
    await expect(page.getByTestId("audio-player")).toBeVisible();
    await expect(chip(page)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-testid="ai-entry"][data-action="transcript"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(right(page).getByTestId("ai-entry-text").first()).toContainText(TRANSCRIPT_MARK);
    expect(host.transcribeRequests().filter((r) => r.method === "POST").map((r) => r.body)).toEqual([{ path: file }]);
    expect(hostText(host, `${file}.transcript.md`)).toContain(TRANSCRIPT_MARK);
    const notes = await until(() => { const t = hostText(host, `${SHARED_ROOT}/Handbook.assets/ai-notes.md`); return t.includes("## Transcript · Netting core · ") ? t : null; });
    expect(notes).toContain(TRANSCRIPT_MARK);
    await page.waitForTimeout(800);
    expect(bodyOf(hostText(host, `${SHARED_ROOT}/Handbook.md`))).toBe(`${before}![[${name}]]`); // the transcript never entered the body
    expect(host.jobs().map((j) => j.state)).toEqual(["done"]);
  });
});

test("[T16-2] a Local note, with a host and a model: saved on disk, embedded, played; never uploaded and never transcribed", async () => {
  await withApp({ host: true }, async (c) => {
    const { page } = c;
    const host = c.host!;
    await openNote(page, LOCAL.id, "Line 3 guides.md");
    const before = bodyOf(c.disk("Line 3 guides.md")!);
    host.clearTranscribeRequests();
    await record(page, 1000);
    const file = await until(() => c.list("Line 3 guides.assets/").find((p) => AUDIO_NAME.test(p.split("/").pop()!)));
    expect(statSync(join(c.root, file)).size).toBeGreaterThan(1000);
    const name = file.split("/").pop()!;
    await until(() => c.disk("Line 3 guides.md")?.includes(`![[${name}]]`));
    expect(bodyOf(c.disk("Line 3 guides.md")!)).toBe(`${before}![[${name}]]`);
    await expect(page.getByTestId("audio-player")).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(chip(page)).toHaveCount(0);
    await expect(page.getByTestId("audio-transcribe")).toHaveCount(0);
    expect(host.transcribeRequests().filter((r) => r.method === "POST")).toEqual([]);
    expect(host.list("").filter((p) => AUDIO_NAME.test(p.split("/").pop() ?? ""))).toEqual([]);
  });
});

test("[T16-2] no host at all: the recording is saved and embedded, no Transcribe button, nothing sent anywhere", async () => {
  await withApp({ host: false }, async (c) => {
    const { page } = c;
    await openNote(page, LOCAL.id, "Line 3 guides.md");
    await record(page, 1000);
    await until(() => c.list("Line 3 guides.assets/").find((p) => AUDIO_NAME.test(p.split("/").pop()!)));
    await expect(page.getByTestId("audio-player")).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(chip(page)).toHaveCount(0);
    await expect(page.getByTestId("audio-transcribe")).toHaveCount(0);
    expect((await state(page)).audio).toMatchObject({ transcribe: false, job: null });
  });
});

test("[T16-2] a host with model null: a Shared recording is uploaded and embedded, no chip, no Transcribe button, no job", async () => {
  await withApp({ host: true, model: null }, async (c) => {
    const { page } = c;
    const host = c.host!;
    await openNote(page, SHARED.id, "Handbook.md");
    await record(page, 1000);
    await until(() => host.list(`${SHARED_ROOT}/Handbook.assets/`).find((p) => AUDIO_NAME.test(p.split("/").pop()!)));
    await expect(page.getByTestId("audio-player")).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(chip(page)).toHaveCount(0);
    await expect(page.getByTestId("audio-transcribe")).toHaveCount(0);
    expect(host.transcribeRequests().filter((r) => r.method === "POST")).toEqual([]);
  });
});
