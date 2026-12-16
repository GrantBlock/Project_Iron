// S14 acceptance (Lydia, written before the code): the device frame control and the frame element of ViewingArea, and the
// rect Frag captures. jsdom has no layout, so sizes are checked in e2e/s14-device-frame.spec.ts. Contract: ../../../tickets/S14-CONTRACT.md §2.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Shortcut } from "../native/shortcut";
import { ViewingArea, type ViewingAreaProps } from "./ViewingArea";

afterEach(cleanup);

const shortcut = { id: "sc-1", label: "Hoard", type: "web", target: "http://localhost:4318/hoard/", opensIn: "viewing-area" } as unknown as Shortcut;
function props(over: Partial<ViewingAreaProps & { frame: string; onFrame: (f: string) => void }> = {}) {
  return { shortcut, url: "http://localhost:4318/hoard/", mode: "view-only", embed: "iframe", stale: false, staleSince: null, onMode: vi.fn(), onClose: vi.fn(), onStalled: vi.fn(), onBlocked: vi.fn(), frame: "fit", onFrame: vi.fn(), ...over } as unknown as ViewingAreaProps;
}
const group = () => within(screen.getByRole("toolbar", { name: "Session bar" })).getByRole("group", { name: "Device frame" });

describe("S14 ViewingArea device frame", () => {
  it("the session bar has a group 'Device frame' with Phone, Tablet and Fit; the current one is pressed", () => {
    for (const frame of ["phone", "tablet", "fit"]) {
      cleanup();
      render(<ViewingArea {...props({ frame })} />);
      const names = within(group()).getAllByRole("button").map((b) => b.textContent?.trim());
      expect(names).toEqual(["Phone", "Tablet", "Fit"]);
      const pressed = within(group()).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent?.trim());
      expect(pressed).toEqual([{ phone: "Phone", tablet: "Tablet", fit: "Fit" }[frame]]);
    }
  });

  it("a click calls onFrame with the chosen frame", () => {
    const p = props({ frame: "fit" }) as unknown as { onFrame: ReturnType<typeof vi.fn> };
    render(<ViewingArea {...(p as unknown as ViewingAreaProps)} />);
    fireEvent.click(within(group()).getByRole("button", { name: "Tablet" }));
    fireEvent.click(within(group()).getByRole("button", { name: "Phone" }));
    fireEvent.click(within(group()).getByRole("button", { name: "Fit" }));
    expect(p.onFrame.mock.calls.map((c) => c[0])).toEqual(["tablet", "phone", "fit"]);
  });

  it("the frame element carries data-frame and the web view; the ground is web-ground", () => {
    render(<ViewingArea {...props({ frame: "phone" })} />);
    const ground = screen.getByTestId("web-ground");
    const frame = screen.getByTestId("web-frame");
    expect(frame.getAttribute("data-frame")).toBe("phone");
    expect(ground.contains(frame)).toBe(true);
    expect(frame.contains(screen.getByTestId("web-view"))).toBe(true);
  });

  it("exactly one element is the Frag capture rect, and it is the frame (the framed rect, not the ground)", () => {
    for (const frame of ["phone", "tablet", "fit"]) {
      cleanup();
      render(<ViewingArea {...props({ frame })} />);
      const all = document.querySelectorAll("[data-frag-capture]");
      expect(all.length, frame).toBe(1);
      expect(all[0]).toBe(screen.getByTestId("web-frame"));
      expect(all[0]).not.toBe(screen.getByTestId("web-ground"));
    }
  });

  it("the overlay and the Control frame stay in the view area in every frame", () => {
    render(<ViewingArea {...props({ frame: "tablet", mode: "view-only" })} />);
    expect(screen.getByTestId("view-only-overlay")).toBeTruthy();
    cleanup();
    render(<ViewingArea {...props({ frame: "tablet", mode: "control" })} />);
    expect(screen.queryByTestId("view-only-overlay")).toBeNull();
    expect(screen.getByTestId("control-frame")).toBeTruthy();
  });
});
