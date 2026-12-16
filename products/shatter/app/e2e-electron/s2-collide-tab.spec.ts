import { expect, test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { annotationsJson, b64, collideBytes, markdownPackage, readBack, SNIP_PNG, snipPackage } from "../tests/fixtures/collide/make";
import { launch } from "./launch";

// S2 acceptance (Lydia, written before the code): Collide as a tab type in the real Electron app
// (`xvfb-run -a pnpm e2e:electron --trace off -g s2`). Real files; fixtures made with Collide's own writer. Contract: ../../tickets/S2-CONTRACT.md.
//   - UI flows: clips POSTed to this PC's host (its own HTTP API, access password set through the bridge) land in the session's clips folder;
//     `Open in Collide` opens them; Save writes back; the file on disk changed and reopens (Collide's reader, and the tab again).
//   - Bridge flows: a temp Collide save folder (Settings -> Collide folders) is allowed; any path outside it and the session folder is refused.
//     `window.shatter.collide.open({ sessionId, file | clipId })` and `.save({ sessionId, file }, bytes)` are the bridge (contract section 3).

type Collide = { name: string; file: string; format: string; dirty: boolean; shapes: number; text: string | null };
type St = { activeSession: string | null; sessions: { id: string; name: string }[]; viewer: { kind?: string; collide?: Collide }; frag?: { threadKey: string | null } };
type Bridge = {
  collide: {
    saveFolders(f: string[]): Promise<unknown>;
    open(ref: unknown): Promise<{ file: string; name: string; format: string; bytes: Uint8Array }>;
    save(ref: unknown, bytes: Uint8Array): Promise<{ file: string }>;
  };
  host: { setPassword(p: string): Promise<unknown> };
};
type W = { __shatter?: { state?: () => St }; shatter?: Bridge };

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__shatter!.state!());
const front = async (page: Page) => (await state(page)).viewer.collide!;
const tab = (page: Page) => page.getByTestId("collide-tab");
const save = (page: Page) => tab(page).getByRole("button", { name: "Save", exact: true });
const clipRow = (page: Page, name: string) => page.getByRole("complementary", { name: "Clipboard" }).getByRole("list", { name: "Clipboard" }).getByRole("listitem").filter({ hasText: name });

const PW = "s2-test-password";
async function boot() {
  const port = await freePort();
  const l = await launch({ isolateHome: true, settings: (h) => ({ mode: "host", port, host: "", saveLocation: join(h, "sessions") }) });
  const page = await l.app.firstWindow();
  await page.waitForFunction(() => typeof (window as unknown as W).__shatter?.state === "function");
  await page.evaluate((p) => (window as unknown as W).shatter!.host.setPassword(p), PW);
  await page.getByRole("complementary", { name: "Sessions" }).getByRole("button", { name: "New session", exact: true }).click();
  await expect.poll(async () => (await state(page)).sessions.length).toBe(1);
  const sid = (await state(page)).sessions[0].id;
  const sessionsRoot = join(l.home, "sessions");
  return { ...l, page, port, sid, sessionsRoot };
}
async function postClip(port: number, sid: string, body: Record<string, unknown>) {
  const res = await fetch(`http://127.0.0.1:${port}/sessions/${sid}/clips`, { method: "POST", headers: { "content-type": "application/json", "x-shatter-key": PW }, body: JSON.stringify({ origin: "collide", sourcePC: "pc-2", ...body }) });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
}
/** The one session folder under the save location; a clip's file is <folder>/clips/<clipId>/<name>, the clip id being the host's. */
const sessionFolder = (root: string) => join(root, readdirSync(root)[0]);
function clipFile(root: string, name: string): string {
  const clips = join(sessionFolder(root), "clips");
  const dir = readdirSync(clips).find((n) => !n.endsWith(".json") && existsSync(join(clips, n, name)));
  if (!dir) throw new Error(`no clip file ${name} under ${clips}`);
  return join(clips, dir, name);
}

async function typeAtEnd(page: Page, text: string) {
  await tab(page).locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
}
async function drawRectangle(page: Page) {
  await tab(page).getByRole("button", { name: /^Rectangle/ }).click();
  const box = (await tab(page).getByTestId("canvas").boundingBox())!;
  const a = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.4 };
  const b = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.55 };
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

test("s2 a .collide Markdown package from the clipboard: open, edit, Save writes Collide's package to the file, reopen shows the edit; Frag thread key", async () => {
  const t = await boot();
  try {
    const { page } = t;
    const bytes = collideBytes(markdownPackage({ file: "notes.md", text: "# Placeholder notes\n\nFirst line.\n" }));
    await postClip(t.port, t.sid, { type: "file", name: "notes-one", files: [{ name: "notes-one.collide", data: b64(bytes) }] });
    await clipRow(page, "notes-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect(tab(page)).toBeVisible();
    const c = await front(page);
    expect(c).toMatchObject({ name: "notes-one.collide", format: "collide", dirty: false });
    expect(c.file).toBe(clipFile(t.sessionsRoot, "notes-one.collide"));
    await expect(page.locator("[data-frag-capture]")).toHaveCount(1);
    const st = await state(page);
    if (st.frag) expect(st.frag.threadKey).toBe("collide:notes-one.collide"); // the desktop app has the Frag hook
    await typeAtEnd(page, "Edited on disk.");
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    const onDisk = new Uint8Array(readFileSync(c.file));
    expect(readBack(onDisk)).toMatchObject({ kind: "markdown" });
    expect(readBack(onDisk).text).toContain("Edited on disk.");
    expect(onDisk[0]).toBe(0x50); // still a zip package
    // reopen: another Collide item in front, then this one again
    await postClip(t.port, t.sid, { type: "file", name: "board-one", files: [{ name: "board-one.collide", data: b64(collideBytes(snipPackage({ shapes: 1 }))) }] });
    await clipRow(page, "board-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect.poll(async () => (await front(page)).name).toBe("board-one.collide");
    await clipRow(page, "notes-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect(tab(page).locator(".cm-content")).toContainText("Edited on disk.");
  } finally {
    await t.close();
  }
});

test("s2 a Markdown clip saves as Markdown and a PNG snip saves as a .collide beside it, on disk", async () => {
  const t = await boot();
  try {
    const { page } = t;
    await postClip(t.port, t.sid, { type: "markdown", name: "readme-one", files: [{ name: "readme-one.md", data: b64(new TextEncoder().encode("# Hello\n\nA line.\n")) }] });
    const png = SNIP_PNG();
    await postClip(t.port, t.sid, {
      type: "snip",
      name: "snip-one",
      files: [
        { name: "source.png", data: b64(png) },
        { name: "annotations.json", data: b64(new TextEncoder().encode(annotationsJson(1))) }, // one callout already on the snip (Planner S2 answer 1)
        { name: "export.png", data: b64(png) },
      ],
    });

    await clipRow(page, "readme-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect(tab(page)).toBeVisible();
    expect(await front(page)).toMatchObject({ format: "markdown", name: "readme-one.md" });
    await typeAtEnd(page, "Edited.");
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    const md = readFileSync(clipFile(t.sessionsRoot, "readme-one.md"));
    expect(md.toString("utf8")).toContain("Edited.");
    expect(md[0]).not.toBe(0x50);

    await clipRow(page, "snip-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect.poll(async () => (await front(page)).format).toBe("png");
    expect((await front(page)).shapes).toBe(1); // the snip's existing annotation shows (annotations.json applied through Collide's parseAnnotations)
    await drawRectangle(page);
    await expect.poll(async () => (await front(page)).shapes).toBe(2);
    await save(page).click();
    await expect.poll(async () => (await front(page)).dirty).toBe(false);
    const c = await front(page);
    expect(c).toMatchObject({ name: "source.collide", format: "collide" });
    expect(readBack(new Uint8Array(readFileSync(c.file)))).toMatchObject({ kind: "snip", shapes: 2 });
    const pngPath = c.file.replace(/source\.collide$/, "source.png");
    expect(Buffer.from(readFileSync(pngPath)).equals(Buffer.from(png))).toBe(true); // the PNG did not change
    // opening the snip clip again opens what was saved
    await clipRow(page, "readme-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await clipRow(page, "snip-one").getByRole("button", { name: "Open in Collide", exact: true }).click();
    await expect.poll(async () => (await front(page)).shapes).toBe(2);
  } finally {
    await t.close();
  }
});

test("s2 the bridge: files in a Collide save folder open and save; a path outside the allowed folders is refused", async () => {
  const t = await boot();
  const extra = realpathSync(mkdtempSync(join(tmpdir(), "shatter-s2-collide-")));
  try {
    const { page } = t;
    const markups = join(extra, "Markups");
    const other = join(extra, "elsewhere");
    mkdirSync(markups, { recursive: true });
    mkdirSync(other, { recursive: true });
    const original = collideBytes(snipPackage({ shapes: 1 }));
    writeFileSync(join(markups, "board.collide"), original);
    writeFileSync(join(other, "outside.collide"), original);
    await page.evaluate((f) => (window as unknown as W).shatter!.collide.saveFolders(f), [markups]);

    const call = (kind: "open" | "save", ref: unknown, bytes?: string) =>
      page.evaluate(
        async ([k, r, data]) => {
          const c = (window as unknown as W).shatter!.collide;
          try {
            if (k === "open") {
              const o = await c.open(r);
              return { ok: true as const, name: o.name, format: o.format, size: o.bytes.length };
            }
            const b = Uint8Array.from(atob(data as string), (ch) => ch.charCodeAt(0));
            return { ok: true as const, file: (await c.save(r, b)).file };
          } catch (e) {
            return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
          }
        },
        [kind, ref, bytes ?? ""] as const,
      );

    // open inside the Collide folder works
    expect(await call("open", { sessionId: t.sid, file: join(markups, "board.collide") })).toMatchObject({ ok: true, name: "board.collide", format: "collide", size: original.length });
    // save inside it changes the file on disk, and Collide's reader reopens it
    const edited = collideBytes(snipPackage({ shapes: 3 }));
    expect(await call("save", { sessionId: t.sid, file: join(markups, "board.collide") }, b64(edited))).toEqual({ ok: true, file: join(markups, "board.collide") });
    expect(Buffer.from(readFileSync(join(markups, "board.collide"))).equals(Buffer.from(edited))).toBe(true);
    expect(readBack(new Uint8Array(readFileSync(join(markups, "board.collide"))))).toMatchObject({ kind: "snip", shapes: 3 });
    expect(await call("open", { sessionId: t.sid, file: join(markups, "board.collide") })).toMatchObject({ ok: true, size: edited.length });

    // refused: outside folder, `..` out of the Collide folder, a relative path
    const refused = /session folder or a Collide folder/;
    const a = await call("open", { sessionId: t.sid, file: join(other, "outside.collide") });
    expect(a.ok).toBe(false);
    expect((a as { message: string }).message).toMatch(refused);
    const b = await call("open", { sessionId: t.sid, file: `${markups}/../elsewhere/outside.collide` });
    expect(b.ok).toBe(false);
    const c = await call("save", { sessionId: t.sid, file: join(other, "outside.collide") }, b64(edited));
    expect(c.ok).toBe(false);
    expect((c as { message: string }).message).toMatch(refused);
    expect(Buffer.from(readFileSync(join(other, "outside.collide"))).equals(Buffer.from(original))).toBe(true); // untouched
    expect((await call("open", { sessionId: t.sid, file: "board.collide" })).ok).toBe(false);

    // refused: a symbolic link inside the Collide folder that points outside (skipped where links need a privilege)
    try {
      symlinkSync(join(other, "outside.collide"), join(markups, "link.collide"));
      expect((await call("open", { sessionId: t.sid, file: join(markups, "link.collide") })).ok).toBe(false);
      expect((await call("save", { sessionId: t.sid, file: join(markups, "link.collide") }, b64(edited))).ok).toBe(false);
      expect(Buffer.from(readFileSync(join(other, "outside.collide"))).equals(Buffer.from(original))).toBe(true);
    } catch (e) {
      if (!(e instanceof Error) || !/EPERM|EACCES/.test(e.message)) throw e;
    }

    // the Collide folder setting is the whole allow list: with it cleared the same file is no longer allowed (default folder is Documents/Collide/Markups)
    await page.evaluate(() => (window as unknown as W).shatter!.collide.saveFolders([]));
    expect((await call("open", { sessionId: t.sid, file: join(markups, "board.collide") })).ok).toBe(false);
  } finally {
    rmSync(extra, { recursive: true, force: true });
    await t.close();
  }
});
