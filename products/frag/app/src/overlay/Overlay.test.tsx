// The Frag circle's page (#overlay).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOverlay, Overlay, OVERLAY_TITLE } from "./Overlay";

afterEach(() => {
  cleanup();
  delete (window as unknown as { frag?: unknown }).frag;
});

describe("Overlay", () => {
  it("only #overlay is the circle's page", () => {
    expect([isOverlay("#overlay"), isOverlay(""), isOverlay("#other")]).toEqual([true, false, false]);
  });

  it("one button with the mark; pressing it asks the desktop app for a snapshot", async () => {
    const take = vi.fn(async () => ({}));
    (window as unknown as { frag: unknown }).frag = { snap: { take, onTaken: () => () => {} } };
    render(<Overlay />);
    const b = screen.getByRole("button", { name: OVERLAY_TITLE });
    expect(b.querySelector('[data-testid="frag-mark"]')).toBeTruthy();
    fireEvent.click(b);
    await waitFor(() => expect(take).toHaveBeenCalledOnce());
  });

  it("a failure shows on the circle and in its tooltip", async () => {
    (window as unknown as { frag: unknown }).frag = { snap: { take: async () => Promise.reject(new Error("no screen")), onTaken: () => () => {} } };
    render(<Overlay />);
    fireEvent.click(screen.getByTestId("overlay-circle"));
    await waitFor(() => expect(screen.getByTestId("overlay-circle").className).toContain("failed"));
    expect(screen.getByTestId("overlay-circle").title).toBe("no screen");
  });
});
