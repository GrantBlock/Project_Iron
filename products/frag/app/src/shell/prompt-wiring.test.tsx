// T5 (Lydia): the chat sends buildPrompt's output to engine.ask (default pack Frag, subject General; the pickers come in T6/T10).
// Contract: Shell's bridgeEngine builds `buildPrompt({ pack: <the "frag" pack of bundledPacks>, subject: getSubject("general"),
//   context: <text naming the shown item, e.g. its name "Shot 1 · 10:00:00 AM"; a line saying the viewing area is empty when nothing is shown>,
//   question, history: <the earlier non-error messages of this chat as { role, text }> })` and passes it as `prompt` to window.frag.engine.ask.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { bundledPacks } from "../frag/bundledPacks";
import { NO_CHARACTER_VOICE, SHARED_RULES } from "../frag/prompt";
import { getSubject } from "../frag/subjects";

const shot = { path: "/ud/Local/captures/snap-1.png", dataUrl: "data:image/png;base64,S1", width: 1, height: 1, takenAt: "2026-12-12T10:00:00.000Z", minimized: false };

function desktop() {
  let fire: ((s: unknown) => void) | undefined;
  let n = 0;
  const ask = vi.fn(async (...args: unknown[]) => (void args, { answer: `Answer ${++n}.`, seen: [], assumed: [] as string[] }));
  (window as unknown as { frag: unknown }).frag = {
    settings: { get: async () => ({ mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" }), save: async (s: unknown) => s },
    snap: { take: vi.fn(), onTaken: (l: (s: unknown) => void) => ((fire = l), () => (fire = undefined)) },
    engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
  };
  return { ask, shoot: () => act(() => fire!(shot)) };
}
const send = async (q: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: q } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
};
afterEach(() => {
  cleanup();
  localStorage.clear();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("the prompt the engine receives", () => {
  it("is buildPrompt's: shared rules first, Frag with no character voice, General notes, the shown item, the question last", async () => {
    const d = desktop();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    d.shoot();
    await send("What is open?");
    await within(screen.getByRole("complementary", { name: "Chat" })).findByText("Answer 1.");
    const { prompt, imagePath } = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(imagePath).toBe(shot.path);
    expect(prompt.startsWith(SHARED_RULES)).toBe(true);
    expect(prompt).toContain(NO_CHARACTER_VOICE);
    expect(prompt).toContain(getSubject("general").promptNotes);
    expect(prompt).toMatch(/Shot 1 · /);
    expect(prompt.trimEnd().endsWith("What is open?")).toBe(true);
    // the default pack is Frag: nothing of Thud's character layer
    const thud = bundledPacks.find((p) => p.id === "thud")!;
    for (const t of [thud.animal!, thud.motto!, thud.personality!]) expect(prompt).not.toContain(t);
  });

  it("the second question carries the first question and answer as history", async () => {
    const d = desktop();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    await send("First question?");
    const chat = within(screen.getByRole("complementary", { name: "Chat" }));
    await chat.findByText("Answer 1.");
    await send("Second question?");
    await chat.findByText("Answer 2.");
    const second = (d.ask.mock.calls[1][0] as { prompt: string }).prompt;
    expect(second).toContain("First question?");
    expect(second).toContain("Answer 1.");
    expect(second.trimEnd().endsWith("Second question?")).toBe(true);
    const first = (d.ask.mock.calls[0][0] as { prompt: string }).prompt;
    expect(first).not.toContain("Answer 1.");
  });

  it("with nothing in the viewing area the context says so and no image path is sent", async () => {
    const d = desktop();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    await send("Hello");
    await within(screen.getByRole("complementary", { name: "Chat" })).findByText("Answer 1.");
    const req = d.ask.mock.calls[0][0] as { prompt: string; imagePath?: string };
    expect(req.imagePath).toBeUndefined();
    expect(req.prompt).toMatch(/empty|nothing/i);
  });
});
