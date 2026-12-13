// T6 review round 1 (Hrongar): Shared text only keeps this PC's shots (also after a restart), the list/save race, one save at a
// time with a retry after a failure, the modal "Include shots?" question, Ctrl+Shift+F with the chat collapsed, and the host
// queue on close.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { drainPending, pendingShared } from "../../../../../packages/scope";

const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };
const ANSWER = { answer: "It is the Frag window.", seen: ["a"], assumed: [] };
const shotOf = (n: number) => ({ path: `/ud/Local/captures/snap-${n}.png`, dataUrl: `data:image/png;base64,S${n}`, width: 1, height: 1, takenAt: `2026-12-12T10:0${n}:00.000Z`, minimized: false });

type Save = (t: unknown) => Promise<unknown>;
function desktop(opts: { list?: () => Promise<unknown[]>; save?: Save } = {}) {
  let fire: ((s: unknown) => void) | undefined;
  const save = vi.fn(opts.save ?? (async (t: unknown) => t));
  const list = vi.fn(opts.list ?? (async () => []));
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask: vi.fn(async () => ANSWER) },
    threads: { save, list },
  };
  return { save, list, shoot: (n: number) => act(() => fire!(shotOf(n))) };
}
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));
const box = () => chat().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
const ready = () => waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
const ask = async (q: string, n: number) => {
  fireEvent.change(box(), { target: { value: q } });
  fireEvent.click(chat().getByRole("button", { name: "Send" }));
  await waitFor(() => expect(chat().getAllByText(ANSWER.answer)).toHaveLength(n));
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lastSaved = (save: ReturnType<typeof vi.fn>) => save.mock.calls[save.mock.calls.length - 1][0] as Record<string, any>;
const tabTitles = () => screen.getAllByRole("tab").map((t) => t.querySelector(".tn")!.textContent);
const shareTextOnly = () => {
  fireEvent.click(chat().getByRole("button", { name: "Share" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Text only" }));
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  drainPending();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("Shared text only keeps the shots on this PC", () => {
  it("the saved thread keeps localShots and localImagePath; the host's queued copy has neither", async () => {
    const d = desktop();
    render(<App />);
    await ready();
    d.shoot(1);
    await ask("What is open?", 1);
    shareTextOnly();
    await waitFor(() => expect(lastSaved(d.save).scope).toBe("shared"));
    const t = lastSaved(d.save);
    expect(t.shots).toEqual([]);
    expect(t.localShots).toEqual([expect.objectContaining({ path: shotOf(1).path })]);
    expect(t.messages[0]).toMatchObject({ localImagePath: shotOf(1).path });
    expect(t.messages[0].imagePath).toBeUndefined();
    const queued = JSON.stringify(pendingShared());
    expect(queued).toContain("What is open?");
    expect(queued).not.toContain("snap-1.png");
    expect(queued).not.toContain("local");
  });

  it("after a restart, Make local brings the shots back from localShots", async () => {
    const restored = {
      id: "session-1",
      title: "Session 1",
      scope: "shared",
      ownerPc: "PC",
      updatedAt: "2026-12-12T10:00:00.000Z",
      current: null,
      shots: [],
      localShots: [{ id: "s1", name: "Shot 1 · 10:00:00 AM", path: shotOf(1).path, takenAt: shotOf(1).takenAt, dataUrl: "data:image/png;base64,R1" }],
      messages: [
        { id: "m1", role: "grant", text: "Q?", at: 1, imageName: "Shot 1 · 10:00:00 AM", localImagePath: shotOf(1).path, image: "data:image/png;base64,R1" },
        { id: "m2", role: "frag", text: "A.", at: 2, seen: [], assumed: [], imageName: "Shot 1 · 10:00:00 AM", localImagePath: shotOf(1).path, image: "data:image/png;base64,R1" },
      ],
    };
    const d = desktop({ list: async () => [restored] });
    render(<App />);
    await screen.findByText("A.");
    expect(screen.getByTestId("stage").querySelector("img")!.getAttribute("src")).toBe("data:image/png;base64,R1");
    fireEvent.click(chat().getByRole("button", { name: "Make local" }));
    await waitFor(() => expect(lastSaved(d.save).scope).toBe("local"));
    expect(lastSaved(d.save).shots).toEqual([{ id: "s1", name: "Shot 1 · 10:00:00 AM", path: shotOf(1).path, takenAt: shotOf(1).takenAt }]);
    expect(lastSaved(d.save).messages.map((m: { imagePath?: string }) => m.imagePath)).toEqual([shotOf(1).path, shotOf(1).path]);
    expect(lastSaved(d.save).localShots).toBeUndefined();
  });
});

describe("the list/save race", () => {
  it("nothing is saved before list() answers; a live session whose id a restored thread has gets the next number", async () => {
    let answer: (v: unknown[]) => void = () => undefined;
    const d = desktop({ list: () => new Promise((r) => (answer = r)) });
    render(<App />);
    await ready();
    d.shoot(1);
    await new Promise((r) => setTimeout(r, 20));
    expect(d.save).not.toHaveBeenCalled();
    const old = { id: "session-1", title: "Session 1", scope: "local", ownerPc: "PC", updatedAt: "u", current: null, shots: [], messages: [{ id: "o", role: "grant", text: "Old?", at: 1 }] };
    await act(async () => answer([old, { ...old, id: "session-2", title: "Session 2" }]));
    expect(tabTitles()).toEqual(["Session 1", "Session 2", "Session 3"]);
    await waitFor(() => expect(d.save).toHaveBeenCalledOnce());
    expect(lastSaved(d.save)).toMatchObject({ id: "session-3", title: "Session 3", shots: [{ path: shotOf(1).path }] });
    // the live session stays in front with its shot; the restored one keeps its conversation
    expect(screen.getByRole("tab", { name: /Session 3/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: /Session 1/ }));
    expect(chat().getByText("Old?")).toBeTruthy();
  });
});

describe("one save at a time; a failed save is tried again", () => {
  it("a change made while a save is in flight waits, then the latest is saved", async () => {
    const pending: (() => void)[] = [];
    const d = desktop({ save: (t) => new Promise((r) => pending.push(() => r(t))) });
    render(<App />);
    await ready();
    d.shoot(1);
    await waitFor(() => expect(d.save).toHaveBeenCalledOnce());
    d.shoot(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(d.save).toHaveBeenCalledOnce();
    await act(async () => pending.shift()!());
    await waitFor(() => expect(d.save).toHaveBeenCalledTimes(2));
    expect(lastSaved(d.save).shots).toHaveLength(2);
  });

  it("a save that fails shows its message and is retried on the next change", async () => {
    let fail = true;
    const d = desktop({
      save: async (t) => {
        if (fail) throw new Error("Frag could not write thread.json (EACCES).");
        return t;
      },
    });
    render(<App />);
    await ready();
    d.shoot(1);
    await screen.findByText("Frag could not write thread.json (EACCES).");
    expect(d.save).toHaveBeenCalledOnce();
    fail = false;
    d.shoot(2);
    await waitFor(() => expect(d.save).toHaveBeenCalledTimes(2));
    expect(lastSaved(d.save).shots).toHaveLength(2);
  });
});

describe("the Include shots? question is modal", () => {
  it("aria-modal, Tab and Shift+Tab stay on its two buttons, Escape anywhere cancels and focus goes back to Share", () => {
    render(<App />);
    const share = chat().getByRole("button", { name: "Share" });
    fireEvent.click(share);
    const dlg = screen.getByRole("dialog", { name: "Include shots?" });
    expect(dlg.getAttribute("aria-modal")).toBe("true");
    const textOnly = within(dlg).getByRole("button", { name: "Text only" });
    const withShots = within(dlg).getByRole("button", { name: "Include shots" });
    expect(document.activeElement).toBe(textOnly);
    fireEvent.keyDown(textOnly, { key: "Tab" });
    expect(document.activeElement).toBe(withShots);
    fireEvent.keyDown(withShots, { key: "Tab" });
    expect(document.activeElement).toBe(textOnly);
    fireEvent.keyDown(textOnly, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(withShots);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(chat().getByRole("button", { name: "Share" }));
  });

  it("after an answer the focus is on Make local", () => {
    render(<App />);
    shareTextOnly();
    expect(document.activeElement).toBe(chat().getByRole("button", { name: "Make local" }));
  });
});

describe("Ctrl+Shift+F with the chat collapsed", () => {
  it("opens the chat and focuses its message box; a held key (repeat) does nothing", async () => {
    desktop();
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Collapse chat" }));
    expect(screen.queryByRole("complementary", { name: "Chat" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true, repeat: true });
    expect(screen.queryByRole("complementary", { name: "Chat" })).toBeNull();
    const notCancelled = fireEvent.keyDown(document.body, { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true });
    expect(notCancelled).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });
});

describe("closing a Shared session", () => {
  it("takes it out of the host queue", () => {
    render(<App />);
    shareTextOnly();
    expect(pendingShared().map((x) => x.id)).toEqual(["session-1"]);
    fireEvent.click(within(screen.getByRole("tab", { name: /Session 1/ })).getByRole("button", { name: "Close Session 1" }));
    expect(pendingShared()).toEqual([]);
  });
});
