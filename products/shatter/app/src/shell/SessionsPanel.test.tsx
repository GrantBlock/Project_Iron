// T2 (Hrongar): the Sessions list in the shell (jsdom, browser build): New session, open, rename, state, pin.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../App";
import type { RefStateV1 } from "./refState";

const state = () => (window as unknown as { __shatter: { state(): RefStateV1 } }).__shatter.state();
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Sessions in the left panel", () => {
  it("New session opens a tab; rename, state and pin follow in the list, the tab and the hook", async () => {
    render(<App />);
    const side = screen.getByRole("complementary", { name: "Sessions" });
    await act(async () => fireEvent.click(within(side).getByRole("button", { name: "New session" })));
    await waitFor(() => expect(state().sessions).toHaveLength(1));
    const [s] = state().sessions;
    expect(s).toMatchObject({ name: "Session 1", state: "wip", pinned: false, tags: [] });
    expect(state()).toMatchObject({ view: "session", activeSession: s.id });
    expect(state().tabs).toEqual([{ id: `session-${s.id}`, kind: "session", title: "Session 1", sessionId: s.id }]);

    fireEvent.click(within(side).getByRole("button", { name: "Options for Session 1" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const box = within(side).getByRole("textbox", { name: "Session name" });
    fireEvent.change(box, { target: { value: "Kitchen" } });
    await act(async () => fireEvent.keyDown(box, { key: "Enter" }));
    await waitFor(() => expect(state().tabs[0].title).toBe("Kitchen"));

    fireEvent.click(within(side).getByRole("button", { name: "Options for Kitchen" }));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Mark usable" })));
    fireEvent.click(within(side).getByRole("button", { name: "Options for Kitchen" }));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Pin" })));
    await waitFor(() => expect(state().sessions[0]).toMatchObject({ name: "Kitchen", state: "usable", pinned: true }));
    expect(within(side).getByRole("listitem").textContent).toContain("usable");

    // Closing the tab shows the empty area; one click on the name opens it again.
    fireEvent.click(screen.getByRole("button", { name: "Close Kitchen" }));
    expect(state()).toMatchObject({ view: "empty", activeSession: null });
    fireEvent.click(within(side).getByRole("button", { name: "Kitchen" }));
    expect(state().activeSession).toBe(s.id);
    expect(screen.getByTestId("session-area").textContent).toContain("session-1/session.json"); // the folder never moves on rename (A)
  });
});
