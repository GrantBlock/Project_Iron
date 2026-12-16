// SPDX-License-Identifier: AGPL-3.0-only
import { test, expect, type Browser, type Page } from "@playwright/test";
import { AGENT_URL, CORE_URL, agentClips, control, setDeviceOnline, uniq } from "./fakes-control";
import { PNG_BYTES, blockedStub, clipRow, clipRows, clipboardWrites, clipsState, maskedStub, mkClip, openPanel, panel, resetClips, rowIds, sectionHeader, seed, selectClip, wholePage } from "./t6-helpers";
import { corePins, opacityOf, peerClip, peerRow, peerRows, peersHeader, pinClip, pinLabelInput, pinnedRow, pinnedRows, pinsState, unpinClip, watchBodies } from "./t7-helpers";

// T7 acceptance (Lydia, written before the app): Pin / Unpin, the Pinned section, pins on every PC, peer clips and Pull, offline
// (J2). Contract: test/T7-CONTRACT.md. Two PCs = two browser contexts on the one fake Agent (as the T3 live specs); "another PC" =
// direct calls to the fake core (pinnedBy dev-2). The fake core's pin API exists since T2; its T7 additions (peer/clips, the test
// hooks, the pin events through the Agent) are written down in T7-CONTRACT.md section 4.

test.beforeEach(async () => {
  await resetClips();
  await corePins.clear();
});
test.afterEach(async () => {
  await corePins.cleanup();
  await setDeviceOnline("dev-2", true).catch(() => undefined);
  await control("core/start").catch(() => undefined);
});

async function twoPcs(browser: Browser): Promise<{ a: Page; b: Page; close(): Promise<void> }> {
  const ca = await browser.newContext();
  const cb = await browser.newContext();
  const a = await ca.newPage();
  const b = await cb.newPage();
  await openPanel(a);
  await openPanel(b);
  return { a, b, close: async () => (await ca.close(), await cb.close()) };
}

test("a pin made by another PC shows in Pinned within 2 s: above Recent, marked, with its source PC, app and content", async ({ page }) => {
  const own = mkClip({ ageMin: 1, content: "this PC recent clip" });
  await seed(own);
  await openPanel(page);
  await expect(clipRow(page, own.id)).toBeVisible();
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 0");
  await expect(panel(page).getByText("No pinned clips.")).toBeVisible();

  const content = `${uniq("PINBODY")} ${"w ".repeat(150)}`;
  const theirs = mkClip({ deviceId: "dev-2", sourceApp: "claude-code", content, ageMin: 90 });
  const { pin } = await corePins.add(theirs, { pinnedBy: "dev-2" });
  const row = pinnedRow(page, theirs.id as string);
  await expect(row).toBeVisible({ timeout: 2000 });
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
  await expect(row).toHaveAttribute("data-pin-id", pin!.id);
  await expect(row).toHaveAttribute("data-section", "pinned");
  await expect(row.getByTestId("clip-pin-marker")).toBeVisible();
  await expect(row.getByTestId("clip-text")).toHaveText(content.slice(0, 200));
  await expect(row.getByTestId("clip-meta")).toHaveText(/^pc-2 · Claude Code\s+1 h$/);
  await expect(row.getByTestId("clip-label")).toHaveCount(0);
  expect((await sectionHeader(page, "pinned").boundingBox())!.y).toBeLessThan((await sectionHeader(page, "recent").boundingBox())!.y);
  expect((await row.boundingBox())!.y).toBeLessThan((await sectionHeader(page, "recent").boundingBox())!.y);
  // this PC's own recent row carries no pin marker
  await expect(clipRow(page, own.id).getByTestId("clip-pin-marker")).toHaveCount(0);
  expect(await clipsState(page)).toEqual({ count: 2, filter: "all" });
  expect((await pinsState(page)).pinned).toEqual([pin!.id]);
});

test("Pin on a recent clip moves it into Pinned (one click, no label), shows Unpin, and the core holds the pin", async ({ page }) => {
  const a = mkClip({ ageMin: 2, content: "pin me please" });
  const b = mkClip({ ageMin: 3, content: "leave me recent" });
  await seed(a, b);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(2);
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 2");

  await pinClip(page, a.id);
  const row = pinnedRow(page, a.id);
  await expect(row).toBeVisible({ timeout: 2000 });
  await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
  await expect(sectionHeader(page, "recent")).toHaveText("This PC · 1");
  await expect(clipRows(page).filter({ has: page.locator(`[data-clip-id="${a.id}"]`) })).toHaveCount(0); // not twice
  await expect(page.locator(`[data-testid="clip-row"][data-clip-id="${a.id}"]`)).toHaveCount(1);
  await expect(row.getByTestId("clip-pin-marker")).toBeVisible();
  await expect(clipRow(page, b.id)).toHaveAttribute("data-section", "recent");
  expect(await rowIds(page)).toEqual([a.id, b.id]); // Pinned first
  expect(await clipsState(page)).toEqual({ count: 2, filter: "all" });

  const sel = await selectClip(page, a.id);
  await expect(sel.getByRole("button", { name: "Unpin", exact: true })).toBeVisible();
  await expect(sel.getByRole("button", { name: "Pin", exact: true })).toHaveCount(0);

  const pins = await corePins.list();
  expect(pins).toHaveLength(1);
  expect(pins[0]).toMatchObject({ clipId: a.id, type: "text", content: "pin me please", pinnedBy: "dev-1", sourceDevice: "dev-1" });
  expect("label" in pins[0]!).toBe(false);
  // the pin stays in the core, so it is still there after a reload, and the clip is still in this PC's history
  await page.reload();
  await expect(pinnedRow(page, a.id)).toBeVisible({ timeout: 5000 });
  expect((await agentClips.list()).map((c) => c.id)).toContain(a.id);
});

test("an optional label is sent with the pin, trimmed, and shown on the pinned row; an empty label sends none", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "labelled clip body" });
  const b = mkClip({ ageMin: 2, content: "unlabelled clip body" });
  await seed(a, b);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(2);

  const row = await selectClip(page, a.id);
  await expect(pinLabelInput(row)).toBeVisible();
  await expect(pinLabelInput(row)).toHaveAttribute("placeholder", /label/i);
  await pinClip(page, a.id, "  Pump curve notes  ");
  await expect(pinnedRow(page, a.id).getByTestId("clip-label")).toHaveText("Pump curve notes", { timeout: 2000 });
  await expect(pinnedRow(page, a.id).getByTestId("clip-text")).toHaveText("labelled clip body");

  await pinClip(page, b.id, "   ");
  await expect(pinnedRow(page, b.id)).toBeVisible({ timeout: 2000 });
  await expect(pinnedRow(page, b.id).getByTestId("clip-label")).toHaveCount(0);

  const pins = await corePins.list();
  expect(pins.find((p) => p.clipId === a.id)?.label).toBe("Pump curve notes");
  expect("label" in pins.find((p) => p.clipId === b.id)!).toBe(false);

  // a pinned row has no label field any more (it is set when pinning)
  const pinnedSel = await selectClip(page, a.id);
  await expect(pinLabelInput(pinnedSel)).toHaveCount(0);
});

test("pin on PC A shows on PC B within 2 s, with its label; unpin on either removes it on both within 2 s", async ({ browser }) => {
  const { a, b, close } = await twoPcs(browser);
  try {
    const clip = mkClip({ ageMin: 1, content: `${uniq("shared-pin")} body` });
    await seed(clip);
    for (const p of [a, b]) await expect(clipRow(p, clip.id)).toBeVisible();

    await pinClip(a, clip.id, "from A");
    await expect(pinnedRow(a, clip.id)).toBeVisible({ timeout: 2000 });
    await expect(pinnedRow(b, clip.id)).toBeVisible({ timeout: 2000 });
    await expect(pinnedRow(b, clip.id).getByTestId("clip-label")).toHaveText("from A");
    await expect(sectionHeader(b, "pinned")).toHaveText("Pinned · on Netting · 1");
    await expect(sectionHeader(b, "recent")).toHaveText("This PC · 0");
    expect((await pinsState(b)).pinned).toEqual((await pinsState(a)).pinned);

    // unpin on A: gone on both; the clip is still in this PC's history, so it is back in Recent
    await unpinClip(a, clip.id);
    for (const p of [a, b]) {
      await expect(pinnedRow(p, clip.id)).toHaveCount(0, { timeout: 2000 });
      await expect(sectionHeader(p, "pinned")).toHaveText("Pinned · on Netting · 0");
      await expect(clipRow(p, clip.id)).toHaveAttribute("data-section", "recent");
    }
    expect(await corePins.list()).toEqual([]);

    // and the other way: pin on B, unpin on A (any PC may unpin any pin, A)
    await pinClip(b, clip.id);
    await expect(pinnedRow(a, clip.id)).toBeVisible({ timeout: 2000 });
    await unpinClip(a, clip.id);
    await expect(pinnedRow(b, clip.id)).toHaveCount(0, { timeout: 2000 });
  } finally {
    await close();
  }
});

test("a pin made through the Agent API (a host app) and an unpin straight on the core show on the page within 2 s", async ({ page }) => {
  const clip = mkClip({ ageMin: 1, content: "pinned by a host app" });
  await seed(clip);
  await openPanel(page);
  await expect(clipRow(page, clip.id)).toBeVisible();
  const reg = await fetch(`${AGENT_URL}/v1/apps/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: "shatter" }) });
  const { token } = (await reg.json()) as { token: string };
  const res = await fetch(`${AGENT_URL}/v1/jolt/pin`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ clipId: clip.id, label: "by Shatter" }) });
  expect(res.status).toBe(200);
  const pin = (await res.json()) as { id: string };
  await expect(pinnedRow(page, clip.id)).toBeVisible({ timeout: 2000 });
  await expect(pinnedRow(page, clip.id).getByTestId("clip-label")).toHaveText("by Shatter");
  expect(await corePins.remove(pin.id)).toBe(200);
  await expect(pinnedRow(page, clip.id)).toHaveCount(0, { timeout: 2000 });
});

test("pins never expire: the clip leaving this PC's history, Clear, and a reload leave the pin in place (J5)", async ({ page }) => {
  const a = mkClip({ ageMin: 1, content: "pin that outlives its history" });
  const b = mkClip({ ageMin: 2, content: "another one" });
  await seed(a, b);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(2);
  await pinClip(page, a.id);
  await expect(pinnedRow(page, a.id)).toBeVisible({ timeout: 2000 });

  expect(await agentClips.remove(a.id)).toBe(200); // the Agent's history limit drops it
  await expect(clipRow(page, b.id)).toBeVisible();
  await expect(pinnedRow(page, a.id)).toBeVisible();
  await agentClips.clear(); // Clear history
  await expect(clipRow(page, b.id)).toHaveCount(0, { timeout: 2000 });
  await expect(pinnedRow(page, a.id)).toBeVisible();
  await expect(pinnedRow(page, a.id).getByTestId("clip-text")).toHaveText("pin that outlives its history");
  await page.reload();
  await expect(pinnedRow(page, a.id)).toBeVisible({ timeout: 5000 });
  expect((await corePins.list()).map((p) => p.clipId)).toEqual([a.id]);
  // the stored pin has no expiry field of any kind
  expect(Object.keys((await corePins.list())[0]!).filter((k) => /expir|ttl|until/i.test(k))).toEqual([]);
});

test("Copy on a pinned text row writes its whole content; an image pin keeps its picture", async ({ page }) => {
  const long = `${uniq("COPYPIN")} ${"word ".repeat(80)}`;
  const text = mkClip({ ageMin: 1, content: long });
  const img = mkClip({ ageMin: 2, type: "image" });
  await seed(text, img);
  await openPanel(page);
  await expect(clipRows(page)).toHaveCount(2);
  await pinClip(page, text.id);
  await pinClip(page, img.id);
  await expect(pinnedRow(page, text.id)).toBeVisible({ timeout: 2000 });
  await expect(pinnedRow(page, img.id)).toBeVisible({ timeout: 2000 });

  const pins = await corePins.list();
  const imgPin = pins.find((p) => p.clipId === img.id)!;
  expect(Array.from(await corePins.blob(imgPin.id))).toEqual(Array.from(PNG_BYTES));
  const thumb = pinnedRow(page, img.id).getByTestId("clip-thumb");
  await expect(thumb).toBeVisible();
  await expect.poll(() => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

  const row = await selectClip(page, text.id);
  await row.getByRole("button", { name: "Copy", exact: true }).click();
  await expect.poll(() => clipboardWrites(page)).toEqual([{ kind: "text", text: long }]);
});

test("a pinned row's actions are Copy, Unpin, Save to Shared; Delete (history) is not offered", async ({ page }) => {
  const a = mkClip({ content: "pinned actions" });
  await seed(a);
  await openPanel(page);
  await pinClip(page, a.id);
  const row = await selectClip(page, a.id);
  const names = await row.locator('[data-testid^="clip-action-"]').evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
  expect(names).toEqual(["Copy", "Unpin", "Save to Shared"]);
});

test.describe("masked and blocked clips are never pinned", () => {
  test("UI: a stub row has no Pin button, and nothing is sent to the core or the Agent's pin route for it", async ({ page }) => {
    const m = maskedStub({ ageMin: 1 });
    const b = blockedStub("os-private", { ageMin: 2 });
    const ok = mkClip({ ageMin: 3, content: "clean neighbour" });
    await seed(m, b, ok);
    await openPanel(page);
    await expect(clipRows(page)).toHaveCount(3);
    const seen = watchBodies(page);
    for (const s of [m, b]) {
      const row = await selectClip(page, s.id);
      await expect(row.getByRole("button", { name: /^(Un)?[Pp]in$/ })).toHaveCount(0);
      await expect(row.getByTestId("clip-pin-label")).toHaveCount(0);
      await expect(row).toHaveAttribute("data-section", "recent");
    }
    await pinClip(page, ok.id); // the clean one still works
    await expect(pinnedRow(page, ok.id)).toBeVisible({ timeout: 2000 });
    expect(await corePins.list()).toHaveLength(1);
    const pinPosts = seen.requests.filter((r) => r.method === "POST" && /\/pins|\/jolt\/pin/.test(r.url));
    expect(pinPosts).toHaveLength(1);
    expect(pinPosts[0]!.body ?? "").not.toContain(m.id as string);
    expect(pinPosts[0]!.body ?? "").not.toContain(b.id as string);
    expect(seen.requests.filter((r) => r.url.includes(m.id as string) || r.url.includes(b.id as string)).every((r) => r.method === "DELETE" || r.method === "GET")).toBe(true);
  });

  test("core API: POST /v1/pins refuses a masked or blocked clip with 403 and makes no pin", async () => {
    const m = maskedStub();
    const b = blockedStub("app-denylist");
    for (const stub of [m, b]) {
      const r = await corePins.add(stub, { pinnedBy: "dev-1" });
      expect(r.status).toBe(403);
    }
    // a hostile body that also carries content is refused too (the schema or the filter check; never a pin)
    const sneaky = { ...m, id: uniq("sneaky"), content: "sneaky body" };
    expect((await corePins.add(sneaky)).status).toBeGreaterThanOrEqual(400);
    expect(await corePins.list()).toEqual([]);
  });

  test("Agent API: POST /v1/jolt/pin of a masked or blocked clip is 403 clip_refused; an unknown clip is 404; a clean one is pinned and unpinned", async () => {
    const m = maskedStub();
    const b = blockedStub("size-limit");
    const ok = mkClip({ content: "clean through the Agent API" });
    await seed(m, b, ok);
    const reg = await fetch(`${AGENT_URL}/v1/apps/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app: "shatter" }) });
    const { token } = (await reg.json()) as { token: string };
    const call = (path: string, body: unknown) => fetch(`${AGENT_URL}/v1/jolt/${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    for (const s of [m, b]) {
      const r = await call("pin", { clipId: s.id });
      expect(r.status).toBe(403);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("clip_refused");
    }
    expect((await call("pin", { clipId: "no-such-clip" })).status).toBe(404);
    expect(await corePins.list()).toEqual([]);
    const good = await call("pin", { clipId: ok.id, label: "api label" });
    expect(good.status).toBe(200);
    const pin = (await good.json()) as { id: string; clipId: string; pinnedBy: string; label?: string };
    expect(pin).toMatchObject({ clipId: ok.id, pinnedBy: "dev-1", label: "api label" });
    expect((await call("unpin", { pinnedId: pin.id })).status).toBe(200);
    expect((await call("unpin", { pinnedId: pin.id })).status).toBe(404);
    expect(await corePins.list()).toEqual([]);
  });
});

test.describe("other PCs' unpinned clips and Pull (J4)", () => {
  test("listed with their PC, app, type and time, never their content; masked clips are not offered; the seed clip is there", async ({ page }) => {
    const p2 = peerClip({ deviceId: "dev-2", sourceApp: "claude-code", ageMin: 3 });
    const p3 = peerClip({ deviceId: "dev-3", type: "markdown", sourceApp: "shatter", ageMin: 130 });
    expect(await corePins.addPeer(p2.clip)).toBe(200);
    expect(await corePins.addPeer(p3.clip)).toBe(200);
    expect(await corePins.addPeer(mkClip({ id: "peer-hidden-masked", deviceId: "dev-3", filter: { status: "masked", reason: "secret-pattern", rule: "synthetic-rule" } }))).toBe(200);
    await resetClips();
    const seen = watchBodies(page);
    await openPanel(page);

    await expect(peerRow(page, p2.id)).toBeVisible({ timeout: 5000 });
    await expect(peerRow(page, p3.id)).toBeVisible();
    await expect(peerRow(page, "peer-clip-1")).toBeVisible(); // the fake core's own seed clip on pc-2
    await expect(peerRow(page, "peer-hidden-masked")).toHaveCount(0);
    await expect(peerRow(page, "peer-clip-masked")).toHaveCount(0);
    await expect(peersHeader(page)).toHaveText(/^Other PCs · \d+$/);
    expect((await sectionHeader(page, "recent").boundingBox())!.y).toBeLessThan((await peersHeader(page).boundingBox())!.y);

    const r2 = peerRow(page, p2.id);
    await expect(r2).toHaveAttribute("data-device-id", "dev-2");
    await expect(r2).toHaveAttribute("data-pulled", "false");
    await expect(r2.getByTestId("peer-meta")).toHaveText(/^pc-2 · Claude Code\s+3 min$/);
    await expect(r2.getByTestId("peer-meta").locator('[data-field="device"]')).toHaveText("pc-2");
    await expect(r2.getByTestId("peer-type")).toHaveText("Text");
    await expect(peerRow(page, p3.id).getByTestId("peer-type")).toHaveText("Markdown");
    await expect(peerRow(page, p3.id).getByTestId("peer-meta")).toHaveText(/^pc-3 · Shatter\s+2 h$/);
    await expect(r2.getByTestId("peer-text")).toHaveCount(0);
    await expect(r2.getByTestId("peer-pull")).toBeEnabled();
    await expect(r2.getByTestId("peer-pull")).toHaveText(/^Pull( from pc-2)?$/);
    await expect(r2.getByRole("button", { name: "Copy" })).toHaveCount(0);
    // other PCs' clips are not in the history rows: the counts of T6 are this PC's and the pins'
    expect(await clipsState(page)).toEqual({ count: 0, filter: "all" });

    // content: not in the DOM, not in the state, not in any answer the page got, no pull request yet
    for (const marker of [p2.marker, p3.marker]) {
      expect(await wholePage(page)).not.toContain(marker);
      expect((await seen.texts()).join("\n")).not.toContain(marker);
    }
    expect(JSON.stringify(await pinsState(page))).not.toContain(p2.marker);
    expect((await pinsState(page)).peers.find((p) => p.clipId === p2.id)).toEqual({ clipId: p2.id, deviceId: "dev-2", pulled: false });
    expect(seen.requests.filter((r) => /peer\/pull/.test(r.url))).toEqual([]);
  });

  test("Pull fetches the clip through /v1/peer/pull; then its content shows and Copy writes it", async ({ page }) => {
    const p = peerClip({ deviceId: "dev-2" });
    await corePins.addPeer(p.clip);
    const seen = watchBodies(page);
    await openPanel(page);
    const row = peerRow(page, p.id);
    await expect(row).toBeVisible({ timeout: 5000 });
    expect(await wholePage(page)).not.toContain(p.marker);

    await row.getByTestId("peer-pull").click();
    await expect(row).toHaveAttribute("data-pulled", "true", { timeout: 2000 });
    await expect(row.getByTestId("peer-text")).toContainText(p.marker);
    await expect(row.getByTestId("peer-pull")).toHaveCount(0);
    const pulls = seen.requests.filter((r) => /peer\/pull/.test(r.url));
    expect(pulls).toHaveLength(1);
    expect(pulls[0]!.method).toBe("POST");
    expect(JSON.parse(pulls[0]!.body ?? "{}")).toEqual({ deviceId: "dev-2", clipId: p.id });
    expect((await pinsState(page)).peers.find((x) => x.clipId === p.id)?.pulled).toBe(true);
    // the app's state still holds ids and flags only, never the text
    expect(JSON.stringify(await pinsState(page))).not.toContain(p.marker);

    await row.getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => clipboardWrites(page)).toEqual([{ kind: "text", text: p.clip.content as string }]);
    // Pull is not Pin: nothing was pinned, nothing was written to this PC's history
    expect(await corePins.list()).toEqual([]);
    expect(await agentClips.list()).toEqual([]);
  });

  test("a hostile core that sends content, blobRef or a preview with the peer list: the page drops them", async ({ page }) => {
    const p = peerClip({ deviceId: "dev-3" });
    await corePins.addPeer(p.clip);
    await page.route("**/v1/core/peer/clips**", async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { clips: Record<string, unknown>[] };
      for (const c of body.clips) Object.assign(c, { content: `LEAK ${p.marker}`, blobRef: "leak-blob", preview: `LEAK ${p.marker}` });
      await route.fulfill({ response: res, json: body });
    });
    await openPanel(page);
    await expect(peerRow(page, p.id)).toBeVisible({ timeout: 5000 });
    expect(await wholePage(page)).not.toContain(p.marker);
    expect(JSON.stringify(await pinsState(page))).not.toContain(p.marker);
    await expect(peerRow(page, p.id).getByTestId("peer-text")).toHaveCount(0);
    await expect(peerRow(page, p.id).getByTestId("peer-pull")).toBeEnabled();
  });

  test("a new clip on another PC shows in Other PCs within 2 s, and leaves when it is gone", async ({ page }) => {
    await openPanel(page);
    await expect(peersHeader(page)).toBeVisible();
    const p = peerClip({ deviceId: "dev-3" });
    await corePins.addPeer(p.clip);
    await expect(peerRow(page, p.id)).toBeVisible({ timeout: 2000 });
    expect(await wholePage(page)).not.toContain(p.marker);
    await corePins.removePeer(p.id);
    await expect(peerRow(page, p.id)).toHaveCount(0, { timeout: 2000 });
  });

  test("a peer clip that is pinned shows once, in Pinned, and is not offered for Pull any more", async ({ page }) => {
    const p = peerClip({ deviceId: "dev-2" });
    await corePins.addPeer(p.clip);
    await openPanel(page);
    await expect(peerRow(page, p.id)).toBeVisible({ timeout: 5000 });
    await corePins.add(p.clip, { pinnedBy: "dev-2" });
    await expect(pinnedRow(page, p.id)).toBeVisible({ timeout: 2000 });
    await expect(peerRow(page, p.id)).toHaveCount(0, { timeout: 2000 });
    await expect(pinnedRow(page, p.id).getByTestId("clip-meta")).toHaveText(/^pc-2 · Claude Code/);
  });

  test("Pull on a device that went offline is refused with an alert and no content shows; the row is greyed first", async ({ page }) => {
    const p = peerClip({ deviceId: "dev-2" });
    await corePins.addPeer(p.clip);
    await openPanel(page);
    const row = peerRow(page, p.id);
    await expect(row).toBeVisible({ timeout: 5000 });
    await setDeviceOnline("dev-2", false);
    await expect(row).toHaveAttribute("data-offline", "true", { timeout: 5000 });
    expect(await opacityOf(row)).toBeLessThan(1);
    await expect(row).toBeVisible(); // last-known list stays
    await expect(row.getByTestId("peer-pull")).toBeDisabled();
    await row.getByTestId("peer-pull").click({ force: true });
    expect(await wholePage(page)).not.toContain(p.marker);
    await setDeviceOnline("dev-2", true);
    await expect(row).toHaveAttribute("data-offline", "false", { timeout: 5000 });
    expect(await opacityOf(row)).toBe(1);
    await expect(row.getByTestId("peer-pull")).toBeEnabled();
  });
});

test("offline (J2): Pinned and other PCs' clips grey out and keep their last-known rows; this PC's clips stay usable; no write leaves the page", async ({ page }) => {
  const own = mkClip({ ageMin: 1, content: "this PC clip while offline" });
  const pinSrc = mkClip({ deviceId: "dev-2", content: "pinned before the outage", ageMin: 30 });
  const p = peerClip({ deviceId: "dev-3" });
  await seed(own);
  await corePins.add(pinSrc, { pinnedBy: "dev-2", label: "keep" });
  await corePins.addPeer(p.clip);
  await openPanel(page);
  await expect(pinnedRow(page, pinSrc.id as string)).toBeVisible({ timeout: 5000 });
  await expect(peerRow(page, p.id)).toBeVisible({ timeout: 5000 });
  expect(await opacityOf(pinnedRow(page, pinSrc.id as string))).toBe(1);
  await expect(pinnedRow(page, pinSrc.id as string)).toHaveAttribute("data-offline", "false");
  const seen = watchBodies(page);

  await control("core/stop");
  try {
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 10_000 });
    const prow = pinnedRow(page, pinSrc.id as string);
    const qrow = peerRow(page, p.id);
    // last-known rows stay, greyed and marked
    await expect(prow).toBeVisible();
    await expect(qrow).toBeVisible();
    for (const r of [prow, qrow]) {
      await expect(r).toHaveAttribute("data-offline", "true");
      expect(await opacityOf(r)).toBeLessThan(1);
    }
    await expect(prow.getByTestId("clip-text")).toHaveText("pinned before the outage");
    await expect(prow.getByTestId("clip-label")).toHaveText("keep");
    await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1 · offline");
    await expect(peerRow(page, "peer-clip-1")).toBeVisible();
    // not greyed: this PC's own clips
    expect(await opacityOf(clipRow(page, own.id))).toBe(1);
    expect(await clipRow(page, own.id).getAttribute("data-offline")).not.toBe("true");

    // writes are disabled
    const sel = await selectClip(page, pinSrc.id as string);
    await expect(sel.getByRole("button", { name: "Unpin", exact: true })).toBeDisabled();
    await sel.getByRole("button", { name: "Unpin", exact: true }).click({ force: true });
    await expect(qrow.getByTestId("peer-pull")).toBeDisabled();
    await qrow.getByTestId("peer-pull").click({ force: true });
    const ownRow = await selectClip(page, own.id);
    await expect(ownRow.getByRole("button", { name: "Pin", exact: true })).toBeDisabled();
    // Copy of a pinned text clip still works: the page holds its content
    await sel.getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => clipboardWrites(page)).toEqual([{ kind: "text", text: "pinned before the outage" }]);
    expect(seen.requests.filter((r) => r.method !== "GET" && r.method !== "OPTIONS" && /\/v1\/core\//.test(r.url))).toEqual([]);
  } finally {
    await control("core/start");
  }
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
  const back = pinnedRow(page, pinSrc.id as string);
  await expect(back).toHaveAttribute("data-offline", "false", { timeout: 5000 });
  expect(await opacityOf(back)).toBe(1);
  expect(await opacityOf(peerRow(page, p.id))).toBe(1);
  const sel2 = await selectClip(page, pinSrc.id as string);
  await expect(sel2.getByRole("button", { name: "Unpin", exact: true })).toBeEnabled({ timeout: 5000 });
});

test("a pin made while the page was offline is listed again after Netting returns (relist on reconnect)", async ({ page }) => {
  await openPanel(page);
  await control("core/stop");
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 10_000 });
  await control("core/start"); // the state of the core is kept; add a pin the page never heard of
  const src = mkClip({ deviceId: "dev-2", content: "made during the gap" });
  await corePins.add(src, { pinnedBy: "dev-2" });
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
  await expect(pinnedRow(page, src.id as string)).toBeVisible({ timeout: 5000 });
});

test("__jolt.state().pins is exactly { pinned, peers } with ids and flags only", async ({ page }) => {
  const src = mkClip({ deviceId: "dev-2", content: uniq("STATEBODY") });
  const { pin } = await corePins.add(src, { pinnedBy: "dev-2" });
  await openPanel(page);
  await expect.poll(async () => (await pinsState(page)).pinned).toEqual([pin!.id]);
  const s = await page.evaluate(() => (window as unknown as { __jolt: { state(): { pins: object } } }).__jolt.state().pins);
  expect(Object.keys(s).sort()).toEqual(["peers", "pinned"]);
  expect(JSON.stringify(s)).not.toContain(src.content as string);
  for (const peer of (s as { peers: object[] }).peers) expect(Object.keys(peer).sort()).toEqual(["clipId", "deviceId", "pulled"]);
});

test("phone width: pins and Other PCs do not make the page scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const src = mkClip({ deviceId: "dev-2", content: "x".repeat(400) });
  await corePins.add(src, { pinnedBy: "dev-2", label: "a rather long label ".repeat(5) });
  await corePins.addPeer(peerClip({ deviceId: "dev-3" }).clip);
  await openPanel(page);
  await page.waitForTimeout(500);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(wide).toBe(false);
});

test("the Pinned and Other PCs rows are listed in Pinned/Recent/Other PCs order in the DOM", async ({ page }) => {
  const own = mkClip({ content: "own recent" });
  await seed(own);
  await corePins.add(mkClip({ deviceId: "dev-2", content: "pinned elsewhere" }), { pinnedBy: "dev-2" });
  await corePins.addPeer(peerClip().clip);
  await openPanel(page);
  await expect(peerRows(page).first()).toBeVisible({ timeout: 5000 });
  await expect(pinnedRows(page)).toHaveCount(1);
  const order = await panel(page).locator('[data-testid="clip-section"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-section")));
  expect(order).toEqual(["pinned", "recent", "peers"]);
});

// keep the imports used by every spec honest
void CORE_URL;
