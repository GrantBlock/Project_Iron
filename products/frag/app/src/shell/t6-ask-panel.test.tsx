// T6 (Lydia, written before the code): the Ask panel in the shell: subject into the prompt, answer lists, reuse of the shot, threads
// saved and restored through window.frag.threads, Local / Shared badges and the Share flow.
//
// Contract for Hrongar (Coder), src/shell/Shell.tsx, parts.tsx, session/ (see also src/chat/t6-ask.test.tsx, src/native/threads.test.ts,
// packages/scope/index.test.ts for the pieces):
//   Engine / prompt: the shell's chat engine (bridgeEngine) receives options { subjectId, characterId } as the 4th argument, calls
//     buildPrompt with getSubject(subjectId) and the pack of characterId (the "frag" pack for now), and RETURNS the engine's whole
//     { answer, seen, assumed } (not just the answer) so ChatPanel can show the lists.
//   Threads (desktop only): window.frag.threads = { save(thread): Promise<Thread>, list(): Promise<Thread[]> } (Thread of
//     src/native/threads.ts). A bridge without `threads` (the older test fakes) is memory only, with no error.
//     - On start the shell calls list(); every thread comes back as a session (tab id = thread id, title = thread.title, scope,
//       shots from thread.shots with dataUrl/path, `current` shown, messages as ChatPanel initialMessages). With threads restored
//       the tab in front is the LAST one listed (A), and "+" continues numbering after the highest "Session n" (A). With none
//       listed the shell opens Session 1 as now. A list() that rejects reads as no threads.
//     - save(thread) is called after each change of a session that has at least one message or one shot: a settled message list
//       (never while a message is pending: no saved payload has a `pending` message), a new shot, Share, Make local. Never for an
//       empty session. The payload is { id, title, scope, current, shots: [{ id, name, path, takenAt }] (only shots with a path),
//       messages: [{ id, role, text, at, imageName?, imagePath?, seen?, assumed?, characterId?, subjectId?, error?, note? }] }:
//       no `image`/`dataUrl` data: URL anywhere in it (the main process adds ownerPc and updatedAt).
//     - Share ("Text only"): scope "shared" via packages/scope `share(thread, { includeShots: false })`, so the saved payload has
//       shots [] and no imagePath on messages; "Include shots" keeps them. Make local: scope "local" and the session's own shots
//       and message pictures are back in the next payload (the shell keeps the originals in memory).
//   Tab badge: inside every SESSION tab (role "tab"), after the title (which stays in the `.tn` element):
//     <span data-testid="tab-badge" title="...">Local</span> | <span ...>Shared</span>; the Settings tab has none. A Shared badge's
//     title contains "waiting for host" while no host is connected (A: always, in Run 1); a Local badge's title does not.
//     Each session has its own scope; a new session is Local.
//   Share / Make local: the ChatPanel header buttons (chat.t6-ask.test.tsx) of the session in front, wired to the session's scope.
//   Ctrl+Shift+F focuses the Message box of the chat in front.
//   Reuse (item 6): ChatPanel's `viewing` (the shown item) goes with every question; no new shot = the same imagePath.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { getSubject } from "../frag/subjects";

const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };
const shotOf = (n: number) => ({ path: `/ud/Local/captures/snap-${n}.png`, dataUrl: `data:image/png;base64,S${n}`, width: 1, height: 1, takenAt: `2026-12-12T10:0${n}:00.000Z`, minimized: false });
const ANSWER = { answer: "It is the Frag window.", seen: ["the Frag window", "an empty viewing area"], assumed: ["this is a test run"] };

function desktop(opts: { threads?: unknown[]; noThreads?: boolean; listFails?: boolean } = {}) {
  let fire: ((s: unknown) => void) | undefined;
  const ask = vi.fn(async (...args: unknown[]) => (void args, ANSWER));
  const save = vi.fn(async (t: unknown) => t);
  const list = vi.fn(async () => {
    if (opts.listFails) throw new Error("no folder");
    return opts.threads ?? [];
  });
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
    ...(opts.noThreads ? {} : { threads: { save, list } }),
  };
  return { ask, save, list, shoot: (n: number) => act(() => fire!(shotOf(n))) };
}
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));
const box = () => chat().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
const ask = async (q: string, answered: number) => {
  fireEvent.change(box(), { target: { value: q } });
  fireEvent.click(chat().getByRole("button", { name: "Send" }));
  await waitFor(() => expect(chat().getAllByText(ANSWER.answer)).toHaveLength(answered));
};
const ready = () => waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
const lastSaved = (save: ReturnType<typeof vi.fn>) => save.mock.calls[save.mock.calls.length - 1][0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const badges = () => screen.getAllByTestId("tab-badge").map((b) => b.textContent);
const tabTitle = (t: HTMLElement) => t.querySelector(".tn")!.textContent;

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("the answer in the app", () => {
  it("shows the answer, Seen and Assumed lists, the thumbnail named like the shot, and Frag", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("What is open?", 1);
    const msg = chat().getByTestId("msg-frag");
    expect(within(msg).getAllByRole("listitem").map((l) => l.textContent)).toEqual([...ANSWER.seen, ...ANSWER.assumed]);
    expect(within(within(msg).getByTestId("msg-shot")).getByText(/^Shot 1 · /)).toBeTruthy();
    expect(within(msg).getByTestId("msg-shot").querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,S1");
    expect(within(msg).getByTestId("msg-character").textContent).toBe("Frag");
  });
});

describe("the subject (T6 item 2)", () => {
  it("the chosen subject is in the prompt (its notes, not General's) and on both saved messages", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    fireEvent.change(chat().getByLabelText("Subject"), { target: { value: "cad" } });
    await ask("What dimension is this?", 1);
    const { prompt } = d.ask.mock.calls[0][0] as { prompt: string };
    expect(prompt).toContain(getSubject("cad").promptNotes);
    expect(prompt).not.toContain(getSubject("general").promptNotes);
    await waitFor(() => expect(d.save).toHaveBeenCalled());
    await waitFor(() => expect(lastSaved(d.save).messages.map((m: { subjectId: string }) => m.subjectId)).toEqual(["cad", "cad"]));
  });

  it("the default is General", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    await ask("Hello", 1);
    expect((d.ask.mock.calls[0][0] as { prompt: string }).prompt).toContain(getSubject("general").promptNotes);
  });

  it("Ctrl+Shift+F focuses the message box of the chat in front", async () => {
    desktop();
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(box());
    expect(box().closest("aside")!.hasAttribute("hidden")).toBe(false);
  });
});

describe("reuse of the shot (T6 item 6)", () => {
  it("every question carries the shown shot's path; no new shot, the same path; a new shot, a new path", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("First?", 1);
    await ask("Second?", 2);
    d.shoot(2);
    await ask("Third?", 3);
    expect(d.ask.mock.calls.map((c) => (c[0] as { imagePath?: string }).imagePath)).toEqual([shotOf(1).path, shotOf(1).path, shotOf(2).path]);
  });
});

describe("threads saved (T6 item 3)", () => {
  it("nothing is saved for an empty session, and the shell lists the saved threads once on start", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    await waitFor(() => expect(d.list).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(d.save).not.toHaveBeenCalled();
  });

  it("saves the session as a thread: path references only, no data URL, no pending message, scope local", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("What is open?", 1);
    await waitFor(() => expect(lastSaved(d.save).messages).toHaveLength(2));
    const t = lastSaved(d.save);
    expect(t).toMatchObject({ id: "session-1", title: "Session 1", scope: "local" });
    expect(t.shots).toEqual([{ id: expect.any(String), name: expect.stringMatching(/^Shot 1 · /), path: shotOf(1).path, takenAt: shotOf(1).takenAt }]);
    expect(t.current).toBe(t.shots[0].id);
    expect(t.messages[0]).toMatchObject({ role: "grant", text: "What is open?", imagePath: shotOf(1).path, imageName: expect.stringMatching(/^Shot 1 · /), subjectId: "general" });
    expect(t.messages[1]).toMatchObject({ role: "frag", text: ANSWER.answer, seen: ANSWER.seen, assumed: ANSWER.assumed, characterId: "frag", subjectId: "general", imagePath: shotOf(1).path });
    for (const [saved] of d.save.mock.calls) {
      const json = JSON.stringify(saved);
      expect(json).not.toContain("data:");
      expect(json).not.toContain('"pending":true');
    }
  });

  it("a shot taken before any question is saved with its session (a thread with shots and no messages)", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await waitFor(() => expect(d.save).toHaveBeenCalled());
    expect(lastSaved(d.save)).toMatchObject({ id: "session-1", messages: [], shots: [{ path: shotOf(1).path }] });
  });

  it("a photo has no capture path, so it is not saved with the thread", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    const file = new File(["x"], "panel.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("photo-input"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId("sees").textContent).toBe("Frag sees: Photo · panel.png"));
    await ask("Look", 1);
    await waitFor(() => expect(lastSaved(d.save).messages).toHaveLength(2));
    expect(lastSaved(d.save).shots.map((s: { path: string }) => s.path)).toEqual([shotOf(1).path]);
  });
});

describe("threads reload on start (T6 item 3)", () => {
  const thread = (n: number, extra: Record<string, unknown> = {}) => ({
    id: `session-${n}`,
    title: `Session ${n}`,
    scope: "local",
    ownerPc: "PC-ONE",
    updatedAt: `2026-12-12T0${n}:00:00.000Z`,
    current: `s${n}`,
    shots: [{ id: `s${n}`, name: `Shot 1 · 1${n}:00:00 AM`, path: `/ud/Local/captures/snap-${n}.png`, takenAt: `2026-12-12T1${n}:00:00.000Z`, dataUrl: `data:image/png;base64,R${n}` }],
    messages: [
      { id: `m${n}a`, role: "grant", text: `Question ${n}?`, at: 1, imagePath: `/ud/Local/captures/snap-${n}.png`, image: `data:image/png;base64,R${n}`, imageName: `Shot 1 · 1${n}:00:00 AM`, subjectId: "cad" },
      { id: `m${n}b`, role: "frag", text: `Answer ${n}.`, at: 2, seen: [`seen ${n}`], assumed: [`assumed ${n}`], characterId: "frag", subjectId: "cad", image: `data:image/png;base64,R${n}`, imageName: `Shot 1 · 1${n}:00:00 AM` },
    ],
    ...extra,
  });

  it("every saved thread is a session tab; the last is in front with its messages, lists and shot; the other keeps its own", async () => {
    desktop({ threads: [thread(1), thread(2)] });
    render(<App />);
    await screen.findByRole("tab", { name: /Session 2/ });
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 1", "Session 2"]);
    expect(screen.getByRole("tab", { name: /Session 2/ }).getAttribute("aria-selected")).toBe("true");
    expect(chat().getByText("Question 2?")).toBeTruthy();
    expect(chat().getByText("Answer 2.")).toBeTruthy();
    expect(within(chat().getByTestId("msg-seen")).getByText("seen 2")).toBeTruthy();
    expect(within(chat().getByTestId("msg-assumed")).getByText("assumed 2")).toBeTruthy();
    expect(screen.getByTestId("stage").querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,R2");
    expect(screen.getByTestId("sees").textContent).toMatch(/^Frag sees: Shot 1 · 12/);
    fireEvent.click(screen.getByRole("tab", { name: /Session 1/ }));
    expect(chat().getByText("Question 1?")).toBeTruthy();
    expect(chat().queryByText("Question 2?")).toBeNull();
    expect(screen.getByTestId("stage").querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,R1");
  });

  it("a question after the restart carries the restored conversation as history; + continues numbering", async () => {
    const d = desktop({ threads: [thread(1), thread(2)] });
    render(<App />);
    await screen.findByText("Answer 2.");
    await ready();
    fireEvent.change(box(), { target: { value: "And then?" } });
    fireEvent.click(chat().getByRole("button", { name: "Send" }));
    await waitFor(() => expect(d.ask).toHaveBeenCalledOnce());
    const { prompt, imagePath } = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(prompt).toContain("Question 2?");
    expect(prompt).toContain("Answer 2.");
    expect(imagePath).toBe("/ud/Local/captures/snap-2.png");
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 1", "Session 2", "Session 3"]);
  });

  it("a restored Shared thread has the Shared badge and Make local; a Local one has Local", async () => {
    desktop({ threads: [thread(1), thread(2, { scope: "shared" })] });
    render(<App />);
    await screen.findByRole("tab", { name: /Session 2/ });
    expect(badges()).toEqual(["Local", "Shared"]);
    expect(chat().getByRole("button", { name: "Make local" })).toBeTruthy();
  });

  it("no saved threads: Session 1 as before; a list that fails reads as none", async () => {
    desktop({ listFails: true });
    render(<App />);
    await ready();
    expect(screen.getAllByRole("tab").map(tabTitle)).toEqual(["Session 1"]);
    expect(screen.getByText("No shots yet")).toBeTruthy();
  });

  it("a bridge without threads works (memory only)", async () => {
    const d = desktop({ noThreads: true });
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("q", 1);
    expect(badges()).toEqual(["Local"]);
  });
});

describe("Local / Shared badges and the Share flow (T6 item 5)", () => {
  it("each session tab shows Local; the Settings tab has no badge; a new session is Local", () => {
    render(<App />);
    expect(badges()).toEqual(["Local"]);
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(badges()).toEqual(["Local", "Local"]);
    expect(within(screen.getByRole("tab", { name: /Settings/ })).queryByTestId("tab-badge")).toBeNull();
  });

  it("Share, Text only: the badge reads Shared (waiting for host), the action is Make local, Make local returns to Local", () => {
    render(<App />);
    expect(screen.getByTestId("tab-badge").getAttribute("title") ?? "").not.toMatch(/waiting for host/);
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    const dlg = screen.getByRole("dialog", { name: "Include shots?" });
    expect(document.activeElement).toBe(within(dlg).getByRole("button", { name: "Text only" }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Text only" }));
    expect(badges()).toEqual(["Shared"]);
    expect(screen.getByTestId("tab-badge").getAttribute("title")).toMatch(/waiting for host/);
    expect(chat().queryByRole("button", { name: "Share" })).toBeNull();
    fireEvent.click(chat().getByRole("button", { name: "Make local" }));
    expect(badges()).toEqual(["Local"]);
    expect(chat().getByRole("button", { name: "Share" })).toBeTruthy();
    expect(screen.getByTestId("tab-badge").getAttribute("title") ?? "").not.toMatch(/waiting for host/);
  });

  it("Include shots also reads Shared", () => {
    render(<App />);
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Include shots" }));
    expect(badges()).toEqual(["Shared"]);
  });

  it("sharing is per session: the other session stays Local, and each keeps its own Make local", () => {
    render(<App />);
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Text only" }));
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    expect(badges()).toEqual(["Shared", "Local"]);
    expect(chat().getByRole("button", { name: "Share" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Session 1/ }));
    expect(chat().getByRole("button", { name: "Make local" })).toBeTruthy();
  });

  it("on the desktop, Text only saves the thread Shared with no shots; Make local saves it Local with its shots back", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("What is open?", 1);
    await waitFor(() => expect(lastSaved(d.save).messages).toHaveLength(2));
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Text only" }));
    await waitFor(() => expect(lastSaved(d.save).scope).toBe("shared"));
    expect(lastSaved(d.save).shots).toEqual([]);
    expect(lastSaved(d.save).messages.every((m: Record<string, unknown>) => m.imagePath === undefined)).toBe(true);
    expect(lastSaved(d.save).messages.map((m: { text: string }) => m.text)).toEqual(["What is open?", ANSWER.answer]);
    // the session itself still has its shot and its conversation
    expect(screen.getByTestId("stage")).toBeTruthy();
    expect(chat().getByText("What is open?")).toBeTruthy();
    fireEvent.click(chat().getByRole("button", { name: "Make local" }));
    await waitFor(() => expect(lastSaved(d.save).scope).toBe("local"));
    expect(lastSaved(d.save).shots).toHaveLength(1);
    expect(lastSaved(d.save).messages[0].imagePath).toBe(shotOf(1).path);
  });

  it("on the desktop, Include shots saves it Shared with the capture paths kept", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("What is open?", 1);
    await waitFor(() => expect(lastSaved(d.save).messages).toHaveLength(2));
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Include shots" }));
    await waitFor(() => expect(lastSaved(d.save).scope).toBe("shared"));
    expect(lastSaved(d.save).shots).toHaveLength(1);
    expect(lastSaved(d.save).shots[0].path).toBe(shotOf(1).path);
    expect(lastSaved(d.save).messages[0].imagePath).toBe(shotOf(1).path);
    expect(JSON.stringify(lastSaved(d.save))).not.toContain("data:");
  });

  it("Share works the same with no desktop bridge (memory), and AI is still off there", () => {
    render(<App />);
    expect(screen.getByTestId("status-engine").textContent).toBe("AI off");
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Text only" }));
    expect(badges()).toEqual(["Shared"]);
  });
});
