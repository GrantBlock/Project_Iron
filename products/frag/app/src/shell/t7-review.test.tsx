// T7 review round 1 (Hrongar, Farengar's items 1 and 2): a "Session n" gets a Shared id unique across PCs at its first Share
// (its own id stays), the host's copy of it is the same tab, and a Shared tab closed here never comes back from the host.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";

const SETTINGS = { mode: "connected", port: 3700, host: "100.64.0.9", nettingHost: "", claudePath: "" };
const thread = (id: string, title: string, scope: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  scope,
  ownerPc: "PC-A",
  updatedAt: "2026-12-12T15:04:00.000Z",
  current: null,
  shots: [],
  messages: [{ id: `${id}-m1`, role: "grant", text: `About ${title}`, at: 1 }],
  ...over,
});

function desktop(opts: { local?: unknown[]; synced?: unknown[] } = {}) {
  let listener: (() => void) | undefined;
  const state = { synced: opts.synced ?? [] };
  const save = vi.fn(async (t: unknown) => t);
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: () => () => undefined },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask: vi.fn() },
    threads: { save, list: async () => opts.local ?? [] },
    sync: { status: async () => ({ state: "connected", queued: 0 }), list: async () => state.synced, onStatus: (l: () => void) => ((listener = l), () => (listener = undefined)) },
  };
  return { save, change: (synced: unknown[]) => act(async () => ((state.synced = synced), listener?.())) };
}
const tabNames = () => screen.getAllByRole("tab").map((t) => t.querySelector(".tn")!.textContent);
const chat = () => within(screen.getByRole("complementary", { name: "Chat" }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("unique Shared ids (item 1)", () => {
  it("the first Share gives a Session n a shared-<time><random> id; the tab and its file keep session-1; the host's copy is the same tab", async () => {
    const d = desktop({ local: [thread("session-1", "Session 1", "local")] });
    render(<App />);
    await waitFor(() => expect(chat().getByText("About Session 1")).toBeTruthy());
    fireEvent.click(chat().getByRole("button", { name: "Share" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Text only" }));
    await waitFor(() => expect((d.save.mock.calls[d.save.mock.calls.length - 1][0] as { scope: string }).scope).toBe("shared"));
    const saved = d.save.mock.calls[d.save.mock.calls.length - 1][0] as { id: string; sharedId: string };
    expect(saved.id).toBe("session-1");
    expect(saved.sharedId).toMatch(/^shared-[a-z0-9]{10,}$/);
    await d.change([thread(saved.sharedId, "Session 1", "shared")]);
    expect(tabNames()).toEqual(["Session 1"]);
  });
});

describe("closed Shared tabs (item 2)", () => {
  it("a Shared tab from the host, once closed, never comes back on the next change", async () => {
    const d = desktop({ synced: [thread("pump-noise", "Pump noise", "shared")] });
    render(<App />);
    await waitFor(() => expect(tabNames()).toContain("Pump noise"));
    fireEvent.click(screen.getByRole("button", { name: "Close Pump noise" }));
    expect(tabNames()).not.toContain("Pump noise");
    await d.change([thread("pump-noise", "Pump noise", "shared", { updatedAt: "2026-12-12T16:00:00.000Z" })]);
    expect(tabNames()).not.toContain("Pump noise");
  });
});
