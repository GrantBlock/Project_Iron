// T9 review round 1 (Hrongar, Coder's test), item 6: a daily retention run that deletes a shot of a live session
// (window.frag.view.onPruned) turns it into the "removed after N days" placeholder, and the next question goes without its path.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { SHOT_REMOVED_NOT_SENT } from "./Shell";

const ANSWER = { answer: "Nothing to see.", seen: [], assumed: [] };
const PATH = "/ud/Local/captures/snap-1.png";

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("retention while Frag runs", () => {
  it("a pruned shot becomes a placeholder and is not sent", async () => {
    let shot: ((s: unknown) => void) | undefined;
    let pruned: ((p: string[]) => void) | undefined;
    const ask = vi.fn(async (...args: unknown[]) => (void args, ANSWER));
    (window as unknown as { frag: unknown }).frag = {
      settings: { get: async () => ({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "", retentionDays: 3 }), save: vi.fn(async (s: unknown) => s) },
      snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((shot = l), () => (shot = undefined)) },
      engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
      threads: { save: vi.fn(async (t: unknown) => t), list: async () => [] },
      view: { capture: async () => ({ path: "/ud/Local/captures/view-1.png" }), onPruned: (l: (p: string[]) => void) => ((pruned = l), () => (pruned = undefined)) },
    };
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    act(() => shot!({ path: PATH, dataUrl: "data:image/png;base64,S1", width: 1, height: 1, takenAt: "2026-12-20T10:01:00.000Z", minimized: false }));
    expect(within(screen.getByTestId("stage")).getByRole("img")).toBeTruthy();
    act(() => pruned!([PATH, "/ud/Local/captures/other.png"]));
    expect(within(screen.getByTestId("stage")).getByTestId("shot-removed").textContent).toMatch(/removed after 3 days/);
    const chat = within(screen.getByRole("complementary", { name: "Chat" }));
    fireEvent.change(chat.getByRole("textbox", { name: "Message" }), { target: { value: "What was it?" } });
    fireEvent.click(chat.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(chat.getByText(ANSWER.answer)).toBeTruthy());
    expect(ask.mock.calls[0][0]).not.toHaveProperty("imagePath");
    expect(chat.getByTestId("msg-note").textContent).toBe(SHOT_REMOVED_NOT_SENT);
  });
});
