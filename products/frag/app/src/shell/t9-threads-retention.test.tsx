// T9 (Lydia, written before the code): a thread per document (D7), Pin a shot, the "removed after N days" placeholder and the
// "Keep shots (days)" setting (D6), in the shell (jsdom). Retention itself is src/native/retention.test.ts; thread.json is
// src/native/threads-t9.test.ts.
//
// Contract for Hrongar (Coder): src/session/session.ts, thread.ts, SessionView.tsx, src/shell/Shell.tsx, parts.tsx, native/{bridge,threads}.ts.
//   documentRef (A): `documentRefOf(item): string | null` exported from session.ts. A session item of kind "file" -> `file:<fileName>:<size>`
//     (size = File.size in bytes, kept on the item as `size`; addFile takes it); kind "page" -> `page:<url>` (the item's url, the
//     href pageAddress() gave); shots, photos -> null. Same file name AND size, or same URL = the same document.
//   The thread of a session (ThreadPayload.documentRef?: string, saved by threads.save): the key is set when the session's first
//     question is sent while the viewing area shows a file or page item (the shown item's ref), and stays on the thread (first document
//     wins, A). A session that only ever had shots/photos has NO documentRef key and keeps its own thread as today. Opening a
//     file/page alone does not save anything (the shell still never saves an empty session).
//   Adoption (A, "reopen brings the history back"): when a file or page is opened (Open file / Open web page) and a listed
//     thread (a saved thread that is not closed: restored on start or synced) has the same documentRef:
//       - the session where it is opened ADOPTS that thread when it has no messages: the tab becomes that thread (the thread's id,
//         title, scope, messages, shots; the opened document is shown in it), and the other tab that held the same thread, if any,
//         is removed (no duplicate: the thread appears once). Later saves use the thread's id, never a second thread for the document.
//       - when the session has messages already (it is in the thread's own tab, or another conversation): the thread's own tab, if
//         open, comes to the front with the document added and shown; nothing is copied.
//       - a different file name or size, or another URL, adopts nothing (a fresh empty chat, as today).
//     Closed threads are not listed, so they are never adopted. While no thread matches, nothing changes.
//   Pin: in the strip (role list "Shots in this session"), each SHOT (item.kind "shot" with a capture path) has a button named
//     `Pin <item name>` (aria-label) with aria-pressed false/true (toggle), also inside a restored thread; photos, files and pages
//     have none. Pinned goes into the saved payload as shots[].pinned = true (no key when not pinned) on the next save after the
//     click, and comes back pressed from a listed thread. Unpinning removes the key.
//   Removed shots: a listed shot with `missing: true` (no dataUrl) stays a session item (name, path kept, so the next save still
//     has it) and shows a placeholder element data-testid="shot-removed" whose text contains `removed after <N> days`, N =
//     Settings retentionDays, in the stage when it is the shown item and in its strip entry. The chat history still loads.
//   Settings: Settings -> This computer has a number field named "Keep shots (days)" (role spinbutton), value Settings.retentionDays
//     (7 when the saved settings have none), saved with the rest (settings.save gets retentionDays as a number). 0, 366, 1.5 or empty
//     keeps Save disabled (as a bad port does). The ticket's text field: nothing else changes in Settings.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";

const ANSWER = { answer: "It is a pump manual.", seen: ["a page"], assumed: [] };
const shotOf = (n: number) => ({ path: `/ud/Local/captures/snap-${n}.png`, dataUrl: `data:image/png;base64,S${n}`, width: 1, height: 1, takenAt: `2026-12-20T10:0${n}:00.000Z`, minimized: false });
const NOTES = "# Pump check\n\nTorque is 40 Nm on the sample bracket.\n";
const markdown = (name = "notes.md", text = NOTES) => new File([text], name, { type: "text/markdown" });
const NOTES_REF = `file:notes.md:${NOTES.length}`;
const URL1 = "https://example.com/pump-manual";

interface Opts {
  threads?: unknown[];
  retentionDays?: number;
  settings?: Record<string, unknown>;
}
function desktop(opts: Opts = {}) {
  let fire: ((s: unknown) => void) | undefined;
  const settings = opts.settings ?? { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", ...(opts.retentionDays === undefined ? {} : { retentionDays: opts.retentionDays }) };
  const ask = vi.fn(async (...args: unknown[]) => (void args, ANSWER));
  const save = vi.fn(async (t: unknown) => t);
  const saveSettings = vi.fn(async (s: unknown) => s);
  let n = 0;
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => settings, save: saveSettings },
    snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
    threads: { save, list: async () => opts.threads ?? [] },
    view: { capture: async () => ({ path: `/ud/Local/captures/view-${++n}.png` }) },
  };
  return { ask, save, saveSettings, shoot: (k: number) => act(() => fire!(shotOf(k))) };
}
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));
const ready = () => waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
const sends = async (q: string, answers: number) => {
  fireEvent.change(chat().getByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(chat().getByRole("button", { name: "Send" }));
  await waitFor(() => expect(chat().getAllByText(ANSWER.answer)).toHaveLength(answers));
};
const openFile = (f: File) => fireEvent.change(screen.getByTestId("file-input"), { target: { files: [f] } });
const openPage = (url: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Open web page" }));
  const dlg = screen.getByRole("dialog", { name: "Open web page" });
  fireEvent.change(within(dlg).getByRole("textbox", { name: "Web address" }), { target: { value: url } });
  fireEvent.click(within(dlg).getByRole("button", { name: "Open" }));
};
const saved = (save: ReturnType<typeof vi.fn>) => save.mock.calls.map((c) => c[0] as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any
const lastSaved = (save: ReturnType<typeof vi.fn>) => saved(save)[save.mock.calls.length - 1];
const strip = () => screen.getByRole("list", { name: /in this session/i });
const pins = () => within(strip()).queryAllByRole("button", { name: /^Pin / });
const tabNames = () => screen.getAllByRole("tab").map((t) => t.querySelector(".tn")?.textContent);

const msgs = (q: string, a: string) => [
  { id: "m1", role: "grant", text: q, at: 1 },
  { id: "m2", role: "frag", text: a, at: 2, seen: [], assumed: [], characterId: "frag", subjectId: "general" },
];
const docThread = (ref: string, over: Record<string, unknown> = {}) => ({
  id: "session-1",
  title: "Session 1",
  scope: "local",
  ownerPc: "PC",
  updatedAt: "2026-12-19T10:00:00.000Z",
  current: null,
  shots: [],
  messages: msgs("What torque?", "Earlier answer: 40 Nm."),
  documentRef: ref,
  ...over,
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("thread per document", () => {
  it("a question asked while a file is shown saves the thread with the file's documentRef (name and size)", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openFile(markdown());
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md"));
    await sends("What torque?", 1);
    await waitFor(() => expect(lastSaved(d.save)?.messages).toHaveLength(2));
    expect(lastSaved(d.save)).toMatchObject({ id: "session-1", documentRef: NOTES_REF });
  });

  it("a question asked while a web page is shown saves the page's documentRef", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openPage(URL1);
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · Page · example.com"));
    await sends("What is this?", 1);
    await waitFor(() => expect(lastSaved(d.save)?.messages).toHaveLength(2));
    expect(lastSaved(d.save).documentRef).toBe(`page:${URL1}`);
  });

  it("a session with only shots keeps its own thread: no documentRef", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await sends("What is open?", 1);
    await waitFor(() => expect(lastSaved(d.save)?.messages).toHaveLength(2));
    expect("documentRef" in lastSaved(d.save)).toBe(false);
  });

  it("opening a file alone saves nothing (an empty session is never saved)", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    openFile(markdown());
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md"));
    expect(d.save).not.toHaveBeenCalled();
  });

  it("reopening the same file (same name and size) in a new empty session brings the thread's history back, as one tab", async () => {
    const d = desktop({ threads: [docThread(NOTES_REF)] });
    render(<App />);
    await ready();
    await waitFor(() => expect(tabNames()).toEqual(["Session 1"]));
    fireEvent.click(screen.getByRole("button", { name: /new session/i }));
    await waitFor(() => expect(tabNames()).toEqual(["Session 1", "Session 2"]));
    expect(chat().queryByText("Earlier answer: 40 Nm.")).toBeNull();
    openFile(markdown());
    await waitFor(() => expect(chat().getByText("Earlier answer: 40 Nm.")).toBeTruthy());
    expect(chat().getByText("What torque?")).toBeTruthy();
    expect(tabNames()).toEqual(["Session 1"]); // the empty Session 2 became the thread; no duplicate
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md");
    expect(screen.getByTestId("doc-markdown").textContent).toContain("Pump check");
    // the next question goes into the same thread
    await sends("And the screws?", 1);
    await waitFor(() => expect(lastSaved(d.save)?.messages).toHaveLength(4));
    expect(lastSaved(d.save)).toMatchObject({ id: "session-1", documentRef: NOTES_REF });
    expect(new Set(saved(d.save).map((t) => t.id))).toEqual(new Set(["session-1"]));
  });

  it("opening the document in the thread's own (restored) tab keeps its history and shows the document", async () => {
    desktop({ threads: [docThread(NOTES_REF)] });
    render(<App />);
    await ready();
    await waitFor(() => expect(chat().getByText("Earlier answer: 40 Nm.")).toBeTruthy());
    openFile(markdown());
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md"));
    expect(chat().getByText("Earlier answer: 40 Nm.")).toBeTruthy();
    expect(tabNames()).toEqual(["Session 1"]);
  });

  it("a session that already has messages opening the document goes to the thread's own tab, in front", async () => {
    desktop({ threads: [docThread(NOTES_REF, { id: "session-1" }), docThread("file:other.md:5", { id: "session-2", title: "Session 2", messages: msgs("Other?", "Other answer.") })] });
    render(<App />);
    await ready();
    await waitFor(() => expect(chat().getByText("Other answer.")).toBeTruthy()); // the last listed is in front
    openFile(markdown());
    await waitFor(() => expect(chat().getByText("Earlier answer: 40 Nm.")).toBeTruthy());
    expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · File · notes.md");
    expect(tabNames()).toEqual(["Session 1", "Session 2"]);
  });

  it("the same URL brings its thread back; another URL does not", async () => {
    desktop({ threads: [docThread(`page:${URL1}`)] });
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /new session/i }));
    openPage("https://example.com/other-manual");
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 2 · Page · example.com"));
    expect(chat().queryByText("Earlier answer: 40 Nm.")).toBeNull();
    expect(tabNames()).toEqual(["Session 1", "Session 2"]);
    openPage(URL1);
    await waitFor(() => expect(chat().getByText("Earlier answer: 40 Nm.")).toBeTruthy());
    expect(tabNames()).toEqual(["Session 1"]);
  });

  it("the same name with another size, or another name with the same size, is another document: nothing is adopted", async () => {
    desktop({ threads: [docThread(NOTES_REF)] });
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: /new session/i }));
    openFile(markdown("notes.md", `${NOTES}one more line\n`));
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 2 · File · notes.md"));
    expect(chat().queryByText("Earlier answer: 40 Nm.")).toBeNull();
    openFile(markdown("renamed.md"));
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 2 · File · renamed.md"));
    expect(chat().queryByText("Earlier answer: 40 Nm.")).toBeNull();
    expect(tabNames()).toEqual(["Session 1", "Session 2"]);
  });
});

describe("Pin a shot", () => {
  it("each shot has a Pin toggle (aria-pressed); photos, files and pages have none", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    fireEvent.change(screen.getByTestId("photo-input"), { target: { files: [new File(["x"], "panel.png", { type: "image/png" })] } });
    openFile(markdown());
    openPage(URL1);
    await waitFor(() => expect(screen.getByTestId("status-view").textContent).toBe("Session 1 · Page · example.com"));
    await waitFor(() => expect(within(strip()).getAllByRole("listitem")).toHaveLength(4));
    expect(pins()).toHaveLength(1);
    expect(pins()[0].getAttribute("aria-label")).toMatch(/^Pin Shot 1 · /);
    expect(pins()[0].getAttribute("aria-pressed")).toBe("false");
  });

  it("clicking Pin toggles it and the next save has shots[].pinned = true only for that shot; clicking again unpins", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    d.shoot(2);
    await sends("What is open?", 1);
    const buttons = () => pins();
    expect(buttons()).toHaveLength(2);
    buttons().forEach((b) => expect(b.getAttribute("aria-pressed")).toBe("false"));
    // the strip is newest first: [0] is Shot 2
    expect(buttons()[0].getAttribute("aria-label")).toMatch(/^Pin Shot 2 · /);
    fireEvent.click(buttons()[1]);
    expect(buttons()[1].getAttribute("aria-pressed")).toBe("true");
    expect(buttons()[0].getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect((lastSaved(d.save).shots as { path: string; pinned?: boolean }[]).find((s) => s.path.endsWith("snap-1.png"))?.pinned).toBe(true));
    const shots = lastSaved(d.save).shots as { path: string; pinned?: boolean }[];
    expect(shots.find((s) => s.path.endsWith("snap-1.png"))?.pinned).toBe(true);
    expect(shots.find((s) => s.path.endsWith("snap-2.png"))).toBeDefined();
    expect("pinned" in shots.find((s) => s.path.endsWith("snap-2.png"))!).toBe(false);
    fireEvent.click(buttons()[1]);
    expect(buttons()[1].getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect((lastSaved(d.save).shots as { pinned?: boolean }[]).some((s) => "pinned" in s)).toBe(false));
  });

  it("a restored thread shows its pinned shot pressed", async () => {
    desktop({
      threads: [
        {
          id: "session-1",
          title: "Session 1",
          scope: "local",
          ownerPc: "PC",
          updatedAt: "2026-12-19T10:00:00.000Z",
          current: "s2",
          shots: [
            { id: "s1", name: "Shot 1 · 10:01:00 AM", path: "/ud/Local/captures/snap-1.png", takenAt: "2026-12-19T10:01:00.000Z", dataUrl: "data:image/png;base64,S1", pinned: true },
            { id: "s2", name: "Shot 2 · 10:02:00 AM", path: "/ud/Local/captures/snap-2.png", takenAt: "2026-12-19T10:02:00.000Z", dataUrl: "data:image/png;base64,S2" },
          ],
          messages: msgs("q", "a"),
        },
      ],
    });
    render(<App />);
    await ready();
    await waitFor(() => expect(pins()).toHaveLength(2));
    expect(pins().map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]); // newest first
  });
});

describe("shots removed by retention", () => {
  const prunedThread = () => ({
    id: "session-1",
    title: "Session 1",
    scope: "local",
    ownerPc: "PC",
    updatedAt: "2026-12-01T10:00:00.000Z",
    current: "s1",
    shots: [{ id: "s1", name: "Shot 1 · 10:01:00 AM", path: "/ud/Local/captures/snap-1.png", takenAt: "2026-12-01T10:01:00.000Z", missing: true }],
    messages: [{ id: "m1", role: "grant", text: "What was on screen?", at: 1, imagePath: "/ud/Local/captures/snap-1.png", imageName: "Shot 1 · 10:01:00 AM" }, ...msgs("x", "Old answer.").slice(1)],
  });

  it("the thread still loads; the shot shows 'removed after 7 days' in the stage and the strip", async () => {
    desktop({ threads: [prunedThread()] });
    render(<App />);
    await ready();
    await waitFor(() => expect(chat().getByText("Old answer.")).toBeTruthy());
    expect(chat().getByText("What was on screen?")).toBeTruthy();
    const removed = await screen.findAllByTestId("shot-removed");
    expect(removed.length).toBeGreaterThanOrEqual(2); // stage + strip entry
    removed.forEach((r) => expect(r.textContent).toMatch(/removed after 7 days/i));
    expect(within(screen.getByTestId("stage")).getByTestId("shot-removed")).toBeTruthy();
    expect(screen.getByTestId("status-view").textContent).toMatch(/^Session 1 · Shot 1 · /);
  });

  it("N is the Settings value", async () => {
    desktop({ threads: [prunedThread()], retentionDays: 30 });
    render(<App />);
    await ready();
    expect((await screen.findAllByTestId("shot-removed"))[0].textContent).toMatch(/removed after 30 days/i);
  });

  it("the next save of the thread still lists the removed shot with its path", async () => {
    const d = desktop({ threads: [prunedThread()] });
    render(<App />);
    await ready();
    await waitFor(() => expect(chat().getByText("Old answer.")).toBeTruthy());
    await sends("Still there?", 1);
    await waitFor(() => expect(lastSaved(d.save)?.messages).toHaveLength(4));
    expect(lastSaved(d.save).shots).toEqual([{ id: "s1", name: "Shot 1 · 10:01:00 AM", path: "/ud/Local/captures/snap-1.png", takenAt: "2026-12-01T10:01:00.000Z" }]);
    expect(JSON.stringify(lastSaved(d.save))).not.toContain("missing");
  });
});

describe("Settings: Keep shots (days)", () => {
  const openSettings = async () => {
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    return within(await screen.findByTestId("settings"));
  };
  const saveButton = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

  it("is a number field in This computer showing 7 by default, also when the saved settings have no retentionDays", async () => {
    desktop();
    render(<App />);
    const s = await openSettings();
    const field = s.getByRole("spinbutton", { name: "Keep shots (days)" }) as HTMLInputElement;
    expect(field.value).toBe("7");
    expect(field.closest("[data-section='computer']")).not.toBeNull();
  });

  it("shows the saved value and saves a new one as a number with the rest of the settings", async () => {
    const d = desktop({ retentionDays: 14 });
    render(<App />);
    const s = await openSettings();
    const field = s.getByRole("spinbutton", { name: "Keep shots (days)" }) as HTMLInputElement;
    await waitFor(() => expect(field.value).toBe("14"));
    fireEvent.change(field, { target: { value: "30" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(d.saveSettings).toHaveBeenCalled());
    expect(d.saveSettings.mock.calls[0][0]).toMatchObject({ mode: "host", port: 3700, retentionDays: 30 });
  });

  it("0, 366, 1.5 and empty cannot be saved", async () => {
    desktop();
    render(<App />);
    const s = await openSettings();
    const field = s.getByRole("spinbutton", { name: "Keep shots (days)" }) as HTMLInputElement;
    for (const bad of ["0", "366", "1.5", ""]) {
      fireEvent.change(field, { target: { value: "20" } });
      expect(saveButton().disabled).toBe(false);
      fireEvent.change(field, { target: { value: bad } });
      expect(saveButton().disabled).toBe(true);
    }
  });
});
