import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// H1 acceptance: window.__hoard.state() shape. The App (src/App.tsx, default export) installs the hook.
type Hooked = { __hoard?: { state: () => Record<string, unknown> } };
const w = window as unknown as Hooked;

function stubScheme(light: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: q.includes("light") ? light : false,
    media: q,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
async function mount() {
  vi.resetModules();
  const { default: App } = await import("../src/App");
  render(<App />);
  await waitFor(() => expect(typeof w.__hoard?.state).toBe("function"));
  return w.__hoard!.state();
}

describe("H1 window.__hoard.state()", () => {
  beforeEach(() => {
    delete w.__hoard;
    history.replaceState(null, "", "/hoard/");
  });
  afterEach(cleanup);

  it("returns { version, route, tab, theme, connection } and starts on Home, dark, connection unknown", async () => {
    stubScheme(false);
    const s = await mount();
    expect(typeof s.version).toBe("string");
    expect((s.version as string).length).toBeGreaterThan(0);
    expect(typeof s.route).toBe("string");
    expect(s.tab).toBe("home");
    expect(s.theme).toBe("dark");
    expect(s.connection).toBe("unknown");
  });
  it("theme is light when the system prefers light", async () => {
    stubScheme(true);
    const s = await mount();
    expect(s.theme).toBe("light");
  });
});
