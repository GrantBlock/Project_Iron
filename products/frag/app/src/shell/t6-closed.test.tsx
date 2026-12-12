// T6 (Hrongar): in the shell, closing a session tab saves its thread with closed: true (it is not restored on the next start,
// Planner decision (A) 2026-12-12); an empty session that was never saved writes nothing when closed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";

const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };

function desktop() {
  let fire: ((s: unknown) => void) | undefined;
  const save = vi.fn(async (t: unknown) => t);
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask: vi.fn(async () => ({ answer: "A.", seen: [], assumed: [] })) },
    threads: { save, list: vi.fn(async () => []) },
  };
  const shoot = (n: number) =>
    act(() => fire!({ path: `/ud/Local/captures/snap-${n}.png`, dataUrl: `data:image/png;base64,S${n}`, width: 1, height: 1, takenAt: "2026-12-12T10:00:00.000Z", minimized: false }));
  return { save, shoot };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("closing a session tab ends its thread", () => {
  it("a saved session is saved again with closed: true when its tab closes", async () => {
    const d = desktop();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    d.shoot(1);
    await waitFor(() => expect(d.save).toHaveBeenCalled());
    const before = d.save.mock.calls.length;
    fireEvent.click(within(screen.getByRole("tab", { name: /Session 1/ })).getByRole("button", { name: "Close Session 1" }));
    await waitFor(() => expect(d.save.mock.calls.length).toBe(before + 1));
    const last = d.save.mock.calls[before][0] as Record<string, unknown>;
    expect(last).toMatchObject({ id: "session-1", closed: true });
    expect(JSON.stringify(last)).not.toContain("data:");
    // the new empty session that takes its place is not saved
    expect(screen.getAllByRole("tab").map((t) => t.querySelector(".tn")!.textContent)).toEqual(["Session 2"]);
    expect(d.save.mock.calls.slice(before + 1)).toEqual([]);
  });

  it("closing a session that was never saved writes nothing", async () => {
    const d = desktop();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    fireEvent.click(within(screen.getByRole("tab", { name: /Session 2/ })).getByRole("button", { name: "Close Session 2" }));
    fireEvent.click(within(screen.getByRole("tab", { name: /Session 1/ })).getByRole("button", { name: "Close Session 1" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(d.save).not.toHaveBeenCalled();
  });
});
