import { expect, test, type Page } from "@playwright/test";
import { hoardState, openApp, tid } from "./helpers";
import { checkConnection, openPaired, resetFake, setConnection } from "./helpers/pair";
import {
  PHONE_LABEL, PC_LABEL, PHOTO_A, PHOTO_B, effects, fakeThread, fakeUpload, fragState, items, openFragList, openSession, pcNote, sessionRow, setAnswer, setSessions,
  type FragItemSeed,
  type FragSessionSeed,
} from "./helpers/frag";

// H6 acceptance: Frag sessions (S3): list, thread, composer Ask/Note, photos, live notes, streaming answers, offline.
// Selectors and fake controls: TEST-CONTRACT.md, "H6 test contract". SPEC "Frag sessions", success criterion 6, OPEN-18 (no New session).
// Photos are generated PNGs (helpers/frag.ts); GPS stripping is H5's and is not tested here.

test.beforeEach(async ({ request }) => {
  await resetFake(request);
  await setSessions(request, SESSIONS);
});
test.afterEach(async ({ request }) => resetFake(request));

const many = (n: number): FragItemSeed[] =>
  Array.from({ length: n }, (_, i) => ({
    kind: i % 3 === 0 ? "message" : i % 3 === 1 ? "answer" : "note",
    body: `Filler line ${i + 1} about the conveyor guard, long enough to wrap onto a second line on a narrow phone screen.`,
    fromDevice: i % 3 === 1 ? PC_LABEL : PHONE_LABEL,
    createdAt: `2026-12-10T08:${String(i).padStart(2, "0")}:00.000Z`,
  }));
const SESSIONS: FragSessionSeed[] = [
  {
    id: "sg", title: "Conveyor guard markup", updatedAt: "2026-12-13T21:20:00.000Z", summary: "Brackets go on the upper T-slot.",
    items: [
      { kind: "capture", body: "Side-guide bracket layout, line 3.", fromDevice: PC_LABEL, createdAt: "2026-12-13T21:00:00.000Z" },
      { kind: "note", body: "Guard bolt pattern from the floor.", fromDevice: PHONE_LABEL, createdAt: "2026-12-13T21:05:00.000Z" },
      { kind: "message", body: "Where do the new brackets mount?", fromDevice: PHONE_LABEL, createdAt: "2026-12-13T21:10:00.000Z" },
      { kind: "answer", body: "Two brackets on the upper T-slot, about 600 mm apart.", fromDevice: PC_LABEL, createdAt: "2026-12-13T21:20:00.000Z" },
    ],
  },
  { id: "sh", title: "Shop HMI alarm", updatedAt: "2026-12-12T16:00:00.000Z", items: [{ kind: "capture" as const, body: "Alarm 214 on the HMI.", fromDevice: PC_LABEL, createdAt: "2026-12-12T15:50:00.000Z" }, { kind: "answer", body: "Alarm 214 is the VFD overcurrent trip.", fromDevice: PC_LABEL, createdAt: "2026-12-12T16:00:00.000Z" }] },
  { id: "sr", title: "Hoard Run 1 review", updatedAt: "2026-12-10T09:00:00.000Z", items: [] },
  { id: "sl", title: "Long thread session", updatedAt: "2026-12-09T09:00:00.000Z", items: many(14) },
];

/** Paired, on Home, the fixture sessions are on the fake. */
const ready = (page: Page) => openPaired(page, { reset: false });
const send = async (page: Page, text: string) => {
  await tid(page, "composer-input").fill(text);
  await tid(page, "composer-send").click();
};

test.describe("Session list", () => {
  test("rows show title and last activity, newest activity first; rows are 44px+ taps", async ({ page }) => {
    await ready(page);
    await openFragList(page);
    await expect(tid(page, "screen-frag")).toBeVisible();
    await expect(tid(page, "frag-session-row")).toHaveCount(4);
    const ids = await tid(page, "frag-session-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-session-id")));
    expect(ids).toEqual(["sg", "sh", "sr", "sl"]);
    for (const [id, title] of [["sg", "Conveyor guard markup"], ["sh", "Shop HMI alarm"], ["sr", "Hoard Run 1 review"]]) {
      await expect(sessionRow(page, id).getByTestId("frag-session-title")).toHaveText(title);
      await expect(sessionRow(page, id).getByTestId("frag-session-meta")).toHaveText(/\S/);
      expect((await sessionRow(page, id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await tid(page, "frag-session-meta").first().innerText(), "last activity is a time, not the raw ISO string").not.toContain("2026-12-13T21");
    expect(await tid(page, "frag-new-session").count()).toBe(0);
  });

  test("no New session anywhere on the list or in a thread (OPEN-18: Later)", async ({ page }) => {
    await ready(page);
    await openFragList(page);
    await expect(tid(page, "frag-session-row")).toHaveCount(4);
    const none = () => page.getByRole("button", { name: /new\s+(session|chat|conversation)|start\s+(a\s+)?(new\s+)?session/i }).count();
    expect(await none()).toBe(0);
    expect(await tid(page, "frag-new-session").count()).toBe(0);
    await sessionRow(page, "sg").click();
    await expect(tid(page, "frag-thread")).toBeVisible();
    expect(await none()).toBe(0);
    expect(await tid(page, "frag-new-session").count()).toBe(0);
  });

  test("tab state: Frag tab current, route /hoard/frag, state().frag has a session id once loaded", async ({ page }) => {
    await ready(page);
    await openFragList(page);
    await expect(tid(page, "tab-frag")).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveURL(/\/hoard\/frag$/);
    await expect.poll(async () => Object.keys(await fragState(page)).sort()).toEqual(["mode", "recording", "sessionId", "streaming"]); // Planner, ISSUES 48
    expect((await fragState(page)).streaming).toBe(false);
  });

  test("the list follows frag.session.updated: a PC note moves its session to the top within 5 s", async ({ page, request }) => {
    await ready(page);
    await openFragList(page);
    await pcNote(request, { sessionId: "sr", body: "Review done on the desktop." });
    await expect.poll(async () => tid(page, "frag-session-row").first().getAttribute("data-session-id"), { timeout: 5000 }).toBe("sr");
  });
});

test.describe("Session thread", () => {
  test("open a session: title, items oldest to newest (newest at the bottom), kinds and labels", async ({ page }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "frag-thread-title")).toHaveText("Conveyor guard markup");
    await expect(items(page)).toHaveCount(4);
    const kinds = await items(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
    expect(kinds).toEqual(["capture", "note", "message", "answer"]);
    const ys = (await items(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top)));
    expect([...ys].sort((a, b) => a - b), "document order is top to bottom").toEqual(ys);
    await expect(items(page, "note").getByTestId("frag-item-who")).toContainText(`from ${PHONE_LABEL}`);
    await expect(items(page, "note")).toContainText("Guard bolt pattern from the floor.");
    await expect(items(page, "message").getByTestId("frag-item-who")).toContainText(PHONE_LABEL);
    await expect(items(page, "answer").getByTestId("frag-item-who")).toContainText(/frag/i);
    await expect(items(page, "capture").getByTestId("frag-item-who")).toContainText(/capture/i);
    await expect(items(page, "answer")).toContainText("Two brackets on the upper T-slot");
  });

  test("a long thread opens scrolled to the newest item, which sits above the composer", async ({ page }) => {
    await ready(page);
    await openSession(page, "sl");
    await expect(items(page)).toHaveCount(14);
    const last = items(page).last();
    await expect(last).toContainText("Filler line 14");
    await expect(last).toBeInViewport();
    const lb = (await last.boundingBox())!;
    const cb = (await tid(page, "composer").boundingBox())!;
    expect(lb.y + lb.height, "newest item ends above the composer").toBeLessThanOrEqual(cb.y + 1);
    await expect(items(page).first()).not.toBeInViewport();
  });

  test("summary: shown on a session that has one, absent on one that has none", async ({ page }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "frag-summary")).toContainText("Brackets go on the upper T-slot.");
    await tid(page, "frag-back").click();
    await sessionRow(page, "sh").click();
    await expect(tid(page, "frag-thread-title")).toHaveText("Shop HMI alarm");
    await expect(tid(page, "frag-summary")).toHaveCount(0);
  });

  test("back returns to the list on the Frag tab; the session stays the last used", async ({ page }) => {
    await ready(page);
    await openSession(page, "sh");
    await tid(page, "frag-back").click();
    await expect(tid(page, "frag-session-list")).toBeVisible();
    await expect(tid(page, "frag-thread")).toHaveCount(0);
    expect((await hoardState(page)).tab).toBe("frag");
    expect((await fragState(page)).sessionId).toBe("sh");
  });

  test("a reload on /hoard/frag/<id> stays in that thread", async ({ page }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(page).toHaveURL(/\/hoard\/frag\/sg$/);
    await openApp(page, "/hoard/frag/sg");
    await expect(tid(page, "frag-thread")).toBeVisible();
    await expect(tid(page, "frag-thread-title")).toHaveText("Conveyor guard markup");
    await expect(items(page)).toHaveCount(4);
  });

  test("an unknown session id shows the list, not a blank screen", async ({ page }) => {
    await ready(page);
    await openApp(page, "/hoard/frag/no-such-session");
    await expect(tid(page, "frag-session-list")).toBeVisible();
  });

  test("layout: composer above the tab bar, nothing scrolls sideways, also at 200% text", async ({ page }) => {
    await ready(page);
    await openSession(page, "sl");
    const vp = page.viewportSize()!;
    const comp = (await tid(page, "composer").boundingBox())!;
    const bar = (await tid(page, "tab-bar").boundingBox())!;
    expect(comp.y + comp.height).toBeLessThanOrEqual(bar.y + 1);
    expect(bar.y + bar.height).toBeLessThanOrEqual(vp.height + 1);
    expect(comp.x + comp.width).toBeLessThanOrEqual(vp.width + 1);
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    const o = await page.evaluate(() => ({ d: document.documentElement.scrollWidth - document.documentElement.clientWidth, b: document.body.scrollWidth - document.body.clientWidth }));
    expect(o.d).toBeLessThanOrEqual(0);
    expect(o.b).toBeLessThanOrEqual(0);
  });
});

test.describe("Composer: mode, photos, send", () => {
  test("Ask and Note switch: Ask is the default; state().frag.mode follows", async ({ page }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "composer-mode-ask")).toHaveAttribute("aria-pressed", "true");
    await expect(tid(page, "composer-mode-note")).toHaveAttribute("aria-pressed", "false");
    expect((await fragState(page)).mode).toBe("ask");
    await tid(page, "composer-mode-note").click();
    await expect(tid(page, "composer-mode-note")).toHaveAttribute("aria-pressed", "true");
    await expect(tid(page, "composer-mode-ask")).toHaveAttribute("aria-pressed", "false");
    expect((await fragState(page)).mode).toBe("note");
    await tid(page, "composer-mode-ask").click();
    expect((await fragState(page)).mode).toBe("ask");
    for (const id of ["composer-mode-ask", "composer-mode-note", "composer-add-photo", "composer-send"]) {
      expect((await tid(page, id).boundingBox())!.height, id).toBeGreaterThanOrEqual(40);
    }
  });

  test("send is off while the draft is blank and there is no photo; a photo alone turns it on", async ({ page }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "composer-send")).toBeDisabled();
    await tid(page, "composer-input").fill("   ");
    await expect(tid(page, "composer-send")).toBeDisabled();
    await tid(page, "composer-photo-input").setInputFiles([PHOTO_A()]);
    await expect(tid(page, "composer-send")).toBeEnabled();
  });

  test("Add photo: 1+ photos show in a preview strip; each can be removed", async ({ page }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "composer-attachments")).toHaveCount(0);
    await expect(tid(page, "composer-add-photo")).toBeVisible();
    await tid(page, "composer-photo-input").setInputFiles([PHOTO_A(), PHOTO_B()]);
    await expect(tid(page, "composer-attachment")).toHaveCount(2);
    await expect(tid(page, "composer-attachments")).toBeInViewport();
    await tid(page, "composer-attachment-remove").first().click();
    await expect(tid(page, "composer-attachment")).toHaveCount(1);
    const comp = (await tid(page, "composer").boundingBox())!;
    const bar = (await tid(page, "tab-bar").boundingBox())!;
    expect(comp.y + comp.height, "composer with a preview still sits above the tab bar").toBeLessThanOrEqual(bar.y + 1);
  });

  test("Note with 2 photos: on the fake's session within 5 s, labelled from the phone, 2 attachments (SPEC criterion 6)", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await tid(page, "composer-mode-note").click();
    await tid(page, "composer-photo-input").setInputFiles([PHOTO_A(), PHOTO_B()]);
    await expect(tid(page, "composer-attachment")).toHaveCount(2);
    const t0 = Date.now();
    await send(page, "Upper T-slot is clear, photos from the floor");
    let note: { id: string; kind: string; body: string; fromDevice: string; attachments: { id: string; mime: string }[] } | undefined;
    await expect
      .poll(async () => {
        note = (await fakeThread(request, "sg")).items.find((i) => i.kind === "note" && i.body.includes("Upper T-slot is clear"));
        return !!note;
      }, { timeout: 5000, message: "the fake has the note within 5 s" })
      .toBe(true);
    const ms = Date.now() - t0;
    test.info().annotations.push({ type: "note-with-2-photos-ms", description: String(ms) });
    expect(note!.fromDevice).toBe(PHONE_LABEL);
    expect(note!.attachments, "two attachments").toHaveLength(2);
    const ids = note!.attachments.map((a) => a.id);
    expect(new Set(ids).size, "two different uploads").toBe(2);
    for (const id of ids) expect((await fakeUpload(request, id)).complete, `upload ${id} complete`).toBe(true);
    for (const a of note!.attachments) expect(a.mime).toMatch(/^image\//);
    // the phone shows it in the thread, labelled
    const shown = items(page, "note").filter({ hasText: "Upper T-slot is clear" });
    await expect(shown).toHaveCount(1);
    await expect(shown.getByTestId("frag-item-who")).toContainText(`from ${PHONE_LABEL}`);
    await expect(shown.getByTestId("frag-item-attachment")).toHaveCount(2);
    await expect(shown).toHaveAttribute("data-state", "sent", { timeout: 5000 });
    // the composer is clear again; a Note makes no AI call
    await expect(tid(page, "composer-attachment")).toHaveCount(0);
    await expect(tid(page, "composer-input")).toHaveValue("");
    expect(await effects(request, "message"), "a Note posts no message").toHaveLength(0);
    expect(await effects(request, "note")).toHaveLength(1);
    expect((await fragState(page)).streaming).toBe(false);
    await expect(items(page, "answer")).toHaveCount(1); // only the fixture's answer: no new answer after a Note
    await page.waitForTimeout(500);
    await expect(items(page, "answer")).toHaveCount(1);
  });

  test("a Note with text only is on the fake with no attachments, labelled from the phone", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sh");
    await tid(page, "composer-mode-note").click();
    await send(page, "Reset the drive at 4 PM");
    await expect.poll(async () => (await fakeThread(request, "sh")).items.filter((i) => i.kind === "note").length, { timeout: 5000 }).toBe(1);
    const n = (await fakeThread(request, "sh")).items.find((i) => i.kind === "note")!;
    expect(n.body).toBe("Reset the drive at 4 PM");
    expect(n.attachments).toEqual([]);
    await expect(items(page, "note").last().getByTestId("frag-item-who")).toContainText(`from ${PHONE_LABEL}`);
    await expect(items(page).last()).toContainText("Reset the drive at 4 PM"); // newest at the bottom
  });

  test("a photo alone (no text) can be sent as a Note", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sh");
    await tid(page, "composer-mode-note").click();
    await tid(page, "composer-photo-input").setInputFiles([PHOTO_A()]);
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await fakeThread(request, "sh")).items.filter((i) => i.kind === "note").length, { timeout: 5000 }).toBe(1);
    expect((await fakeThread(request, "sh")).items.find((i) => i.kind === "note")!.attachments).toHaveLength(1);
  });
});

test.describe("Ask: the answer streams", () => {
  const FULL = "Two brackets on the upper T-slot, about 600 millimetres apart, clear of the drive end cover.";

  test("tokens arrive one after another: partial text shows before frag.done, then it becomes the answer", async ({ page, request }) => {
    await setAnswer(request, { text: FULL, chunkSize: 8, delayMs: 300 }); // 12 deltas, about 3.6 s
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "composer-mode-ask")).toHaveAttribute("aria-pressed", "true");
    await send(page, "Where do the new brackets mount?");
    // the question shows at once, labelled with the phone
    await expect(items(page, "message").last()).toContainText("Where do the new brackets mount?");
    const stream = tid(page, "frag-streaming");
    await expect(stream).toBeVisible({ timeout: 5000 });
    await expect.poll(async () => (await fragState(page)).streaming).toBe(true);
    const seen: string[] = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 12_000) {
      const txt = (await stream.getByTestId("frag-streaming-text").innerText({ timeout: 250 }).catch(() => null)) ?? null; // Planner, ISSUES 25
      if (txt === null) break;
      if (txt && seen[seen.length - 1] !== txt) seen.push(txt);
      await page.waitForTimeout(40);
    }
    expect(seen.length, `at least 3 distinct partial texts, saw ${JSON.stringify(seen)}`).toBeGreaterThanOrEqual(3);
    for (const s of seen) expect(FULL.startsWith(s), `partial "${s}" is a prefix of the answer`).toBe(true);
    expect(seen[0].length, "the first partial is not the whole answer").toBeLessThan(FULL.length);
    for (let i = 1; i < seen.length; i++) expect(seen[i].length).toBeGreaterThan(seen[i - 1].length);
    // done: the streaming element is gone, the answer item has the full text, streaming is false
    await expect(tid(page, "frag-streaming")).toHaveCount(0);
    await expect(items(page, "answer").last()).toHaveText(new RegExp(FULL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    expect(await items(page).last().getAttribute("data-kind")).toBe("answer");
    await expect.poll(async () => (await fragState(page)).streaming).toBe(false);
    const msgs = await effects(request, "message");
    expect(msgs).toHaveLength(1);
    expect(msgs[0].body).toBe("Where do the new brackets mount?");
    expect(await effects(request, "note"), "Ask posts no note").toHaveLength(0);
  });

  test("the answer is on the fake's thread after done, and is not duplicated on screen", async ({ page, request }) => {
    await setAnswer(request, { text: FULL, chunkSize: 16, delayMs: 100 });
    await ready(page);
    await openSession(page, "sh");
    await send(page, "What does alarm 214 mean?");
    await expect(tid(page, "frag-streaming")).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(async () => (await fakeThread(request, "sh")).items.filter((i) => i.kind === "answer").length).toBe(2);
    await expect(items(page, "answer")).toHaveCount(2);
    await expect(items(page, "answer").last()).toContainText("Two brackets on the upper T-slot");
  });

  test("Ask with a photo: the message carries the upload and the answer still streams", async ({ page, request }) => {
    await setAnswer(request, { text: FULL, chunkSize: 16, delayMs: 100 });
    await ready(page);
    await openSession(page, "sg");
    await tid(page, "composer-photo-input").setInputFiles([PHOTO_A()]);
    await send(page, "Is the upper slot clear in this photo?");
    await expect.poll(async () => (await fakeThread(request, "sg")).items.filter((i) => i.kind === "message").length, { timeout: 5000 }).toBe(2);
    const m = (await fakeThread(request, "sg")).items.filter((i) => i.kind === "message").pop()!;
    expect(m.attachments).toHaveLength(1);
    expect((await fakeUpload(request, m.attachments[0].id)).complete).toBe(true);
    await expect(items(page, "message").last().getByTestId("frag-item-attachment")).toHaveCount(1);
    await expect(items(page, "answer").last()).toContainText("Two brackets", { timeout: 10_000 });
  });

  test("an empty send while an answer streams posts nothing more", async ({ page, request }) => {
    await setAnswer(request, { text: FULL, chunkSize: 8, delayMs: 200 });
    await ready(page);
    await openSession(page, "sh");
    await send(page, "First question");
    await expect(tid(page, "frag-streaming")).toBeVisible({ timeout: 5000 });
    await tid(page, "composer-send").dblclick({ force: true }); // empty draft: nothing is sent
    await expect(tid(page, "frag-streaming")).toHaveCount(0, { timeout: 15_000 });
    expect(await effects(request, "message")).toHaveLength(1);
  });
});

test.describe("Live from a computer", () => {
  test("a note added on a PC shows in the open thread within 5 s, labelled from that PC, at the bottom", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(items(page)).toHaveCount(4);
    const t0 = Date.now();
    await pcNote(request, { sessionId: "sg", body: "Bracket drawing is in Shared now." });
    const shown = items(page, "note").filter({ hasText: "Bracket drawing is in Shared now." });
    await expect(shown).toHaveCount(1, { timeout: 5000 });
    test.info().annotations.push({ type: "pc-note-latency-ms", description: String(Date.now() - t0) });
    await expect(shown.getByTestId("frag-item-who")).toContainText(`from ${PC_LABEL}`);
    await expect(items(page)).toHaveCount(5);
    await expect(items(page).last()).toContainText("Bracket drawing is in Shared now.");
    await expect(shown).toBeInViewport();
  });

  test("a note for another session does not appear in this thread", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await pcNote(request, { sessionId: "sh", body: "Only for the HMI session." });
    await page.waitForTimeout(1500);
    await expect(items(page)).toHaveCount(4);
    await expect(tid(page, "frag-thread")).not.toContainText("Only for the HMI session.");
    await tid(page, "frag-back").click();
    await expect.poll(async () => tid(page, "frag-session-row").first().getAttribute("data-session-id"), { timeout: 5000 }).toBe("sh");
    await sessionRow(page, "sh").click();
    await expect(items(page, "note").filter({ hasText: "Only for the HMI session." })).toHaveCount(1);
  });
});

test.describe("Home composer sends to the last-used session (H6 supersedes H4's 'posts nothing')", () => {
  test("last used = the session opened last; a Note from Home lands there and opens its thread", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sh");
    await tid(page, "tab-home").click();
    await expect(tid(page, "screen-home")).toBeVisible();
    await expect(tid(page, "composer-context")).toContainText("Shop HMI alarm");
    await tid(page, "composer-mode-note").click();
    await send(page, "Sent from Home");
    await expect.poll(async () => (await hoardState(page)).tab).toBe("frag");
    await expect(tid(page, "frag-thread")).toBeVisible();
    await expect(tid(page, "frag-thread-title")).toHaveText("Shop HMI alarm");
    await expect(items(page, "note").filter({ hasText: "Sent from Home" })).toHaveCount(1);
    await expect.poll(async () => (await fakeThread(request, "sh")).items.some((i) => i.kind === "note" && i.body === "Sent from Home"), { timeout: 5000 }).toBe(true);
    expect((await fakeThread(request, "sg")).items.some((i) => i.body === "Sent from Home"), "not the other session").toBe(false);
    expect((await fragState(page)).sessionId).toBe("sh");
  });

  test("with no session used yet, Home targets the session with the latest activity", async ({ page }) => {
    await ready(page);
    await expect(tid(page, "composer-context")).toContainText("Conveyor guard markup");
  });

  test("the last-used session survives a reload", async ({ page }) => {
    await ready(page);
    await openSession(page, "sr");
    await openApp(page, "/hoard/");
    await expect(tid(page, "composer-context")).toContainText("Hoard Run 1 review");
  });

  test("an Ask from Home posts a message to that session and its answer streams in the thread", async ({ page, request }) => {
    await setAnswer(request, { text: "Home answer streaming in pieces.", chunkSize: 6, delayMs: 150 });
    await ready(page);
    await openSession(page, "sh");
    await tid(page, "tab-home").click();
    await send(page, "Quick question from Home");
    await expect.poll(async () => (await hoardState(page)).tab).toBe("frag");
    await expect(items(page, "message").filter({ hasText: "Quick question from Home" })).toHaveCount(1);
    await expect(items(page, "answer").last()).toContainText("Home answer streaming in pieces.", { timeout: 10_000 });
    const msgs = await effects(request, "message");
    expect(msgs).toHaveLength(1);
    expect((await fakeThread(request, "sh")).items.some((i) => i.kind === "message" && i.body === "Quick question from Home")).toBe(true);
  });
});

test.describe("Offline: Ask hidden, Note queues", () => {
  const goOffline = async (page: Page, request: Parameters<typeof setConnection>[0]) => {
    await setConnection(request, "server-down");
    await checkConnection(page);
    await expect.poll(async () => (await hoardState(page)).connection).toBe("server-down");
  };
  const goOnline = async (page: Page, request: Parameters<typeof setConnection>[0]) => {
    await setConnection(request, "online");
    await checkConnection(page);
    await expect.poll(async () => (await hoardState(page)).connection).toBe("online");
  };

  test("with no host reachable Ask is hidden (not just disabled), Note stays and is the mode; Ask returns online", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(tid(page, "composer-mode-ask")).toBeVisible();
    await goOffline(page, request);
    await expect(tid(page, "composer-mode-ask")).toHaveCount(0);
    await expect(tid(page, "composer-mode-note")).toBeVisible();
    await expect(tid(page, "composer-mode-note")).toHaveAttribute("aria-pressed", "true");
    expect((await fragState(page)).mode).toBe("note");
    await expect(tid(page, "composer-input")).toBeEnabled();
    await goOnline(page, request);
    await expect(tid(page, "composer-mode-ask")).toBeVisible();
  });

  test("Home's composer also hides Ask offline", async ({ page, request }) => {
    await ready(page);
    await goOffline(page, request);
    await expect(tid(page, "screen-home")).toBeVisible();
    await expect(tid(page, "composer-mode-ask")).toHaveCount(0);
    await expect(tid(page, "composer-mode-note")).toBeVisible();
  });

  test("an offline Note shows pending, queues in the outbox, and is sent once on reconnect (the fake sees exactly one)", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(items(page)).toHaveCount(4); // thread is cached
    await goOffline(page, request);
    await send(page, "Queued note from the field");
    const shown = items(page, "note").filter({ hasText: "Queued note from the field" });
    await expect(shown).toHaveCount(1);
    await expect(shown).toHaveAttribute("data-state", "pending");
    await expect(shown.getByTestId("frag-item-who")).toContainText("from ["); // even queued, it is labelled from this phone
    await expect.poll(async () => ((await hoardState(page)).outbox as { pending: number }).pending).toBe(1);
    expect(await effects(request, "note"), "nothing reached the fake while it is down").toHaveLength(0);
    await goOnline(page, request);
    await expect.poll(async () => ((await hoardState(page)).outbox as { pending: number }).pending, { timeout: 10_000 }).toBe(0);
    await expect(shown).toHaveAttribute("data-state", "sent", { timeout: 5000 });
    await expect.poll(async () => (await effects(request, "note")).length).toBe(1);
    await page.waitForTimeout(1500); // no late duplicate
    expect(await effects(request, "note")).toHaveLength(1);
    const notes = (await fakeThread(request, "sg")).items.filter((i) => i.kind === "note" && i.body === "Queued note from the field");
    expect(notes).toHaveLength(1);
    expect(notes[0].fromDevice).toBe(PHONE_LABEL);
    await expect(items(page, "note").filter({ hasText: "Queued note from the field" })).toHaveCount(1);
  });

  test("an offline Note with a photo uploads then sends once on reconnect, with 1 attachment", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await goOffline(page, request);
    await tid(page, "composer-photo-input").setInputFiles([PHOTO_A()]);
    await send(page, "Offline note with a photo");
    await expect(items(page, "note").filter({ hasText: "Offline note with a photo" })).toHaveAttribute("data-state", "pending");
    expect(await effects(request, "note")).toHaveLength(0);
    await goOnline(page, request);
    await expect.poll(async () => (await effects(request, "note")).length, { timeout: 15_000 }).toBe(1);
    await page.waitForTimeout(1500);
    expect(await effects(request, "note")).toHaveLength(1);
    const n = (await fakeThread(request, "sg")).items.filter((i) => i.kind === "note" && i.body === "Offline note with a photo");
    expect(n).toHaveLength(1);
    expect(n[0].attachments).toHaveLength(1);
    expect((await fakeUpload(request, n[0].attachments[0].id)).complete).toBe(true);
  });

  test("two offline Notes are sent in the order they were written, one each", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sh");
    await goOffline(page, request);
    await send(page, "First offline note");
    await send(page, "Second offline note");
    await expect.poll(async () => ((await hoardState(page)).outbox as { pending: number }).pending).toBe(2);
    await goOnline(page, request);
    await expect.poll(async () => (await effects(request, "note")).length, { timeout: 10_000 }).toBe(2);
    expect((await effects(request, "note")).map((e) => e.body)).toEqual(["First offline note", "Second offline note"]);
  });

  test("an offline open of a cached thread still shows it, and Ask is hidden after a reload", async ({ page, request }) => {
    await ready(page);
    await openSession(page, "sg");
    await expect(items(page)).toHaveCount(4);
    await setConnection(request, "server-down");
    await page.reload();
    await expect(tid(page, "frag-thread")).toBeVisible({ timeout: 10_000 });
    await expect(items(page)).toHaveCount(4);
    await expect(tid(page, "composer-mode-ask")).toHaveCount(0);
  });
});
