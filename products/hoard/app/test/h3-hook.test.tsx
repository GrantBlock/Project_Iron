import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// H3: a fresh install is unpaired. S0 shows; __hoard.state() has paired:false, deviceName:null, connection:"unknown"
// and still the H1/H2 keys (tab "home"). jsdom has no IndexedDB, so the app uses memory storage: always a fresh install.
type Hooked = { __hoard?: { state: () => Record<string, unknown>; checkConnection?: unknown } };
const w = window as unknown as Hooked;

describe("H3 unpaired app (jsdom)", () => {
  beforeEach(() => {
    delete w.__hoard;
    history.replaceState(null, "", "/hoard/");
    window.matchMedia = ((q: string) => ({
      matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(cleanup);

  it("starts unpaired: S0 with four step rows and a primary button; no tab bar", async () => {
    vi.resetModules();
    const { default: App } = await import("../src/App");
    const { getByTestId, queryByTestId } = render(<App />);
    await waitFor(() => expect(typeof w.__hoard?.state).toBe("function"));
    await waitFor(() => expect(getByTestId("screen-pair")).toBeTruthy());
    for (let n = 1; n <= 4; n++) expect(getByTestId(`pair-step-${n}`)).toBeTruthy();
    expect(getByTestId("pair-step-1").getAttribute("data-state")).toBe("current");
    expect(getByTestId("pair-step-4").getAttribute("data-state")).toBe("todo");
    expect(getByTestId("pair-primary")).toBeTruthy();
    expect(queryByTestId("tab-bar")).toBeNull();
    const s = w.__hoard!.state();
    expect(s).toMatchObject({ paired: false, deviceName: null, connection: "unknown", tab: "home" });
    expect(typeof w.__hoard!.checkConnection).toBe("function");
  });
});
