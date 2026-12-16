// SPDX-License-Identifier: AGPL-3.0-only
import { test, expect, type Page, type Route } from "@playwright/test";
import { agentClips, control, uniq } from "./fakes-control";
import { clipRow, mkClip, openPanel, resetClips, seed, sectionHeader } from "./t6-helpers";
import { corePins, peerClip, peerRow, pinnedRow } from "./t7-helpers";

// ISSUES 22 regression (Lydia, written before the fix): an event published while the page's event stream is not yet open, or is
// reopening, must not be lost. The page lists again when its stream (re)opens (T7-CONTRACT.md section 5), so a clip captured, a pin
// added or removed, or a peer clip added in that window still shows within 2 s of the stream opening. The race is opened
// deterministically: `page.route` holds the page's `/v1/events` connection(s) to the Agent until the test lets them go, and the
// events are made while they are held (nobody listens, so a page that only reads the stream would never hear of them).
//
// Both variants: "first" (the stream has never opened), "reopening" (the first attempts fail, then the retry is held).

const EVENTS = "**/v1/events**";
const LIMIT = 2000; // after the stream opens

interface Gate {
  /** resolves when a held request is waiting */
  reached: Promise<void>;
  release(): void;
  attempts(): number;
}

async function holdEvents(page: Page, mode: "first" | "reopening"): Promise<Gate> {
  let phase: "abort" | "hold" = mode === "first" ? "hold" : "abort";
  let attempts = 0;
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  let reachedResolve!: () => void;
  const reached = new Promise<void>((r) => (reachedResolve = r));
  await page.route(EVENTS, async (route: Route) => {
    attempts += 1;
    if (phase === "abort") {
      await route.abort("failed").catch(() => undefined);
      phase = attempts >= 2 ? "hold" : "abort"; // after two failed attempts the next one is held
      return;
    }
    reachedResolve();
    await opened;
    await route.continue().catch(() => undefined);
  });
  return {
    reached,
    attempts: () => attempts,
    release: () => {
      open();
    },
  };
}

async function arrange(page: Page, mode: "first" | "reopening") {
  await resetClips();
  const base = mkClip({ ageMin: 5, content: "listed before the race" });
  await seed(base);
  const gate = await holdEvents(page, mode);
  await openPanel(page);
  await expect(clipRow(page, base.id)).toBeVisible({ timeout: 5000 }); // the first list does not need the stream
  await Promise.race([gate.reached, new Promise((_, rej) => setTimeout(() => rej(new Error("the page never asked for its event stream again")), 20_000))]);
  return { gate, base };
}

for (const mode of ["first", "reopening"] as const) {
  test.describe(`stream ${mode === "first" ? "not yet open" : "reopening"}`, () => {
    test.beforeEach(async () => {
      await corePins.clear();
    });
    test.afterEach(async () => {
      await corePins.cleanup();
      await control("core/start").catch(() => undefined);
    });

    test("a clip captured while the stream is held shows within 2 s after it opens", async ({ page }) => {
      const { gate } = await arrange(page, mode);
      const late = mkClip({ content: uniq("captured in the window") });
      await seed(late);
      await page.waitForTimeout(300);
      await expect(clipRow(page, late.id)).toHaveCount(0); // nobody has told the page yet
      gate.release();
      await expect(clipRow(page, late.id)).toBeVisible({ timeout: LIMIT });
    });

    test("a pin added and a pin removed while the stream is held are shown within 2 s after it opens", async ({ page }) => {
      const earlier = mkClip({ deviceId: "dev-2", content: "pinned before the race" });
      const keep = (await corePins.add(earlier, { pinnedBy: "dev-2" })).pin!;
      const { gate } = await arrange(page, mode);
      await expect(pinnedRow(page, earlier.id as string)).toBeVisible({ timeout: 5000 });
      const added = mkClip({ deviceId: "dev-3", content: uniq("pinned in the window") });
      await corePins.add(added, { pinnedBy: "dev-3", label: "late pin" });
      expect(await corePins.remove(keep.id)).toBe(200);
      await page.waitForTimeout(300);
      await expect(pinnedRow(page, added.id as string)).toHaveCount(0);
      await expect(pinnedRow(page, earlier.id as string)).toBeVisible(); // still shown: the page has not heard of the unpin
      gate.release();
      await expect(pinnedRow(page, added.id as string)).toBeVisible({ timeout: LIMIT });
      await expect(pinnedRow(page, added.id as string).getByTestId("clip-label")).toHaveText("late pin");
      await expect(pinnedRow(page, earlier.id as string)).toHaveCount(0, { timeout: LIMIT });
      await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 1");
    });

    test("a clip deleted, a pin added and a peer clip added while the stream is held all show within 2 s after it opens", async ({ page }) => {
      const { gate, base } = await arrange(page, mode);
      const pinSrc = mkClip({ ageMin: 1, content: uniq("pin in the window") });
      await seed(pinSrc);
      expect(await agentClips.remove(base.id)).toBe(200);
      await corePins.add(pinSrc, { pinnedBy: "dev-1" });
      const peer = peerClip({ deviceId: "dev-2" });
      await corePins.addPeer(peer.clip);
      await page.waitForTimeout(300);
      gate.release();
      await expect(clipRow(page, base.id)).toHaveCount(0, { timeout: LIMIT });
      await expect(pinnedRow(page, pinSrc.id as string)).toBeVisible({ timeout: LIMIT });
      await expect(peerRow(page, peer.id)).toBeVisible({ timeout: LIMIT });
    });
  });
}
