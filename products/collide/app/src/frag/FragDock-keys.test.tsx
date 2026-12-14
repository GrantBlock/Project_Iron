// T8a review round 1 (Hrongar): the dock's keys and focus. Opening focuses the message box, Escape in the dock closes it,
// closing gives the focus back to the Frag button; Enter while an input method composes does not send.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FragButton, FragDock } from "./FragAdapter";
import { createCollideHost } from "./host";

afterEach(cleanup);

const host = createCollideHost({ bridge: { capture: async () => ({ path: "/p.png", dataUrl: "data:,", width: 1, height: 1 }) }, viewingRect: () => ({ x: 0, y: 0, width: 10, height: 10 }) });

function Harness({ ask }: { ask: () => Promise<{ answer: string; seen: string[]; assumed: string[] }> }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <FragButton open={open} onToggle={() => setOpen((o) => !o)} buttonRef={button} />
      <FragDock open={open} host={host} ask={ask} aiOff={false} onClose={() => setOpen(false)} returnFocus={() => button.current?.focus()} />
    </>
  );
}

describe("FragDock keys and focus", () => {
  it("opening focuses the message box; Escape closes the dock and the focus is back on the Frag button", () => {
    render(<Harness ask={vi.fn()} />);
    fireEvent.click(screen.getByTestId("frag-button"));
    const box = screen.getByRole("textbox", { name: "Message" });
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.getByTestId("frag-dock").hidden).toBe(true);
    expect(document.activeElement).toBe(screen.getByTestId("frag-button"));
  });

  it("Enter while composing does not send", () => {
    const ask = vi.fn(async () => ({ answer: "a", seen: [], assumed: [] }));
    render(<Harness ask={ask} />);
    fireEvent.click(screen.getByTestId("frag-button"));
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Q" } });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(screen.queryByText("Thinking…")).toBeNull();
    expect((box as HTMLTextAreaElement).value).toBe("Q");
  });
});
