import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// H2 acceptance: window.__hoard.state() gains `connection` (still "unknown" until paired, H3) and `outbox: { pending }`.
// jsdom has no IndexedDB: the client singleton must fall back to in-memory storage instead of crashing.
type Hooked = { __hoard?: { state: () => Record<string, unknown> } };
const w = window as unknown as Hooked;

describe("H2 window.__hoard.state()", () => {
  beforeEach(() => {
    delete w.__hoard;
    window.matchMedia = ((q: string) => ({
      matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => cleanup());

  it("has connection and outbox.pending (a number, 0 on a fresh install) next to the H1 keys", async () => {
    const { default: App } = await import("../src/App");
    render(<App />);
    await waitFor(() => expect(typeof w.__hoard?.state).toBe("function"));
    const s = w.__hoard!.state();
    expect(s.connection).toBe("unknown");
    expect(s.outbox).toMatchObject({ pending: 0 });
    expect(typeof (s.outbox as { pending: unknown }).pending).toBe("number");
    expect(s).toHaveProperty("tab");
    expect(s).toHaveProperty("theme");
  });
});
