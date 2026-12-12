// T7 part B, UI side (Lydia, written before the code): a Shared thread shows its owner PC and when it last changed
// (improvement 9), "waiting for host" while the host is away (D22), and Shared threads of other PCs appear as tabs.
//
// Contract for Hrongar (Coder), src/shell/Shell.tsx, session.ts, bridge.ts, preload.cjs, main.cjs:
//   Bridge (desktop only, optional like `threads`): window.frag.sync = {
//     status(): Promise<{ state: "idle" | "connected" | "waiting" | "refused"; queued: number; lastSyncAt?: string; detail?: string }>;
//     onStatus(listener: () => void): () => void;      // fires on any change of status or of the synced threads
//     list(): Promise<Thread[]>;                       // the Shared threads (cache + host + this PC's queued edits), src/native/threads.ts Thread
//   }  (packages/scope/sync.ts `createSync` behind IPC; the shell calls status() and list() on start and again on every onStatus event.)
//   Tab badge title of a Shared session whose thread has ownerPc and updatedAt (restored from Local or from sync.list()):
//       base = `Shared · ${ownerPc} · ${new Date(updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
//     status "connected"  -> base                            (no "waiting for host")
//     status "waiting"    -> `${base} · waiting for host`
//     status "refused"    -> `${base} · host refused the access password`
//     no window.frag.sync -> the title still says "waiting for host" (T6 behaviour) and also names the owner when it is known.
//   Every thread from sync.list() whose id is not already a tab becomes a session tab (title = thread.title, scope Shared, messages
//   restored, not put in front); one with a known id is the same tab (no duplicate). Its badge follows the rule above.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";

const SETTINGS = { mode: "connected", port: 3700, host: "100.64.0.9", nettingHost: "", claudePath: "" };
const UPDATED = "2026-12-12T15:04:00.000Z";
const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const shared = (id: string, title: string, ownerPc: string, text: string) => ({
  id,
  title,
  scope: "shared",
  ownerPc,
  updatedAt: UPDATED,
  current: null,
  shots: [],
  messages: [{ id: `${id}-m1`, role: "grant", text, at: 1 }],
});

type Status = { state: string; queued: number; detail?: string };
function desktop(opts: { local?: unknown[]; synced?: unknown[]; status?: Status; noSync?: boolean } = {}) {
  let listener: (() => void) | undefined;
  const state = { synced: opts.synced ?? [], status: opts.status ?? { state: "connected", queued: 0 } };
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: () => () => undefined },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask: vi.fn() },
    threads: { save: async (t: unknown) => t, list: async () => opts.local ?? [] },
    ...(opts.noSync ? {} : { sync: { status: async () => state.status, list: async () => state.synced, onStatus: (l: () => void) => ((listener = l), () => (listener = undefined)) } }),
  };
  return {
    change: (next: Partial<typeof state>) => act(async () => (Object.assign(state, next), listener?.())),
  };
}
const badgeTitles = () => screen.getAllByTestId("tab-badge").map((b) => b.getAttribute("title"));
const tabNames = () => screen.getAllByRole("tab").map((t) => t.querySelector(".tn")!.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("owner PC and last change on a Shared thread (improvement 9)", () => {
  const local = [shared("session-1", "Session 1", "PC-OTHER", "Why does the pump hum?")];

  it("connected: Shared · owner · time", async () => {
    desktop({ local });
    render(<App />);
    await waitFor(() => expect(badgeTitles()).toEqual([`Shared · PC-OTHER · ${when(UPDATED)}`]));
  });

  it("waiting for host: the same, then 'waiting for host'; it follows the status when it changes", async () => {
    const d = desktop({ local, status: { state: "waiting", queued: 2, detail: "waiting for host" } });
    render(<App />);
    await waitFor(() => expect(badgeTitles()).toEqual([`Shared · PC-OTHER · ${when(UPDATED)} · waiting for host`]));
    await d.change({ status: { state: "connected", queued: 0 } });
    await waitFor(() => expect(badgeTitles()).toEqual([`Shared · PC-OTHER · ${when(UPDATED)}`]));
    expect(badgeTitles()[0]).not.toMatch(/waiting for host/);
  });

  it("the host refused the password: the badge says so", async () => {
    desktop({ local, status: { state: "refused", queued: 1 } });
    render(<App />);
    await waitFor(() => expect(badgeTitles()).toEqual([`Shared · PC-OTHER · ${when(UPDATED)} · host refused the access password`]));
  });

  it("without the sync bridge the title keeps saying waiting for host and names the owner", async () => {
    desktop({ local, noSync: true });
    render(<App />);
    await waitFor(() => expect(badgeTitles()[0]).toMatch(/PC-OTHER/));
    expect(badgeTitles()[0]).toMatch(/waiting for host/);
  });

  it("a Local thread's badge names no owner", async () => {
    desktop({ local: [{ ...shared("session-1", "Session 1", "PC-OTHER", "Q"), scope: "local" }] });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("tab-badge").textContent).toBe("Local"));
    expect(screen.getByTestId("tab-badge").getAttribute("title") ?? "").not.toMatch(/PC-OTHER/);
  });
});

describe("Shared threads from other PCs appear as tabs", () => {
  it("a thread from the host becomes a Shared tab with its owner; its messages open with it", async () => {
    desktop({ synced: [shared("pump-noise", "Pump noise", "PC-A", "Is 40 Nm right?")] });
    render(<App />);
    await waitFor(() => expect(tabNames()).toContain("Pump noise"));
    const tab = screen.getAllByRole("tab").find((t) => t.querySelector(".tn")!.textContent === "Pump noise")!;
    const badge = within(tab).getByTestId("tab-badge");
    expect(badge.textContent).toBe("Shared");
    expect(badge.getAttribute("title")).toBe(`Shared · PC-A · ${when(UPDATED)}`);
    fireEvent.click(tab);
    await waitFor(() => expect(within(screen.getByRole("complementary", { name: "Chat" })).getByText("Is 40 Nm right?")).toBeTruthy());
  });

  it("a thread that arrives later (the host's change event) is added; the same id never twice", async () => {
    const d = desktop({ local: [shared("session-1", "Session 1", "PC-ME", "Mine")], synced: [] });
    render(<App />);
    await waitFor(() => expect(tabNames()).toEqual(["Session 1"]));
    await d.change({ synced: [shared("session-1", "Session 1", "PC-ME", "Mine"), shared("pump-noise", "Pump noise", "PC-A", "Hello")] });
    await waitFor(() => expect(tabNames()).toEqual(["Session 1", "Pump noise"]));
    await d.change({ synced: [shared("session-1", "Session 1", "PC-ME", "Mine"), shared("pump-noise", "Pump noise", "PC-A", "Hello")] });
    expect(tabNames()).toEqual(["Session 1", "Pump noise"]);
  });
});
