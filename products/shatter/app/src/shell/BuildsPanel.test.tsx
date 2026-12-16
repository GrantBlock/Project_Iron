// S13 acceptance (Lydia, written before the code): the "Project Iron builds" section. Contract: ../../../tickets/S13-CONTRACT.md §2.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildApp, BuildsStatus } from "../native/builds/service";
import { BuildsPanel } from "./BuildsPanel";
import { buildUrl } from "./builds";

const app = (name: string, over: Partial<BuildApp> = {}): BuildApp => ({
  name, folder: `products/${name}/app`, port: 4401, path: "/", node: "[pc-1]", web: true, note: null, version: "0.1.0", branch: "development", running: false, status: "stopped", output: "", ...over,
});
const online = (...apps: BuildApp[]): BuildsStatus => ({ online: true, apps });
const OFFLINE: BuildsStatus = { online: false, apps: [] };
const OFFLINE_TEXT = "Demo launcher is not running on this PC. Start it with node tools/iron-demo/launcher.mjs (see tools/iron-demo/README.md).";

function backendOf(answer: () => BuildsStatus) {
  return {
    status: vi.fn(async () => answer()),
    start: vi.fn(async (name: string) => ({ name, status: "building" })),
    stop: vi.fn(async (name: string) => ({ name, status: "stopped" })),
  };
}
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
async function show(answer: () => BuildsStatus, onOpen = vi.fn()) {
  const backend = backendOf(answer);
  render(<BuildsPanel backend={backend} onOpen={onOpen} />);
  await flush();
  return { backend, onOpen };
}
const region = () => screen.getByRole("region", { name: "Project Iron builds" });
const row = (name: string) => within(within(region()).getByRole("list", { name: "Builds" })).getAllByRole("listitem").find((li) => li.getAttribute("data-app") === name)!;
const dot = (name: string) => within(row(name)).getByTestId("build-dot");

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("S13 builds section: rows", () => {
  it("one row per app in launcher order, with name, version and branch", async () => {
    await show(() => online(app("hoard"), app("collide", { version: "0.2.0", branch: "feature-x", port: 4402 }), app("netting", { web: false, note: "no web build yet" })));
    expect(region().getAttribute("data-state")).toBe("online");
    const items = within(within(region()).getByRole("list", { name: "Builds" })).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-app"))).toEqual(["hoard", "collide", "netting"]);
    expect(row("hoard").textContent).toContain("hoard");
    expect(row("hoard").textContent).toContain("0.1.0");
    expect(row("hoard").textContent).toContain("development");
    expect(row("collide").textContent).toContain("0.2.0");
    expect(row("collide").textContent).toContain("feature-x");
  });

  it("a null version or branch is simply left out", async () => {
    await show(() => online(app("hoard", { version: null, branch: null })));
    expect(row("hoard").textContent).not.toMatch(/null|undefined/);
  });

  it("the status dot carries the launcher status and a tone in data attributes (green running, amber building/starting, red stopped/failed)", async () => {
    const expected: [BuildApp["status"], string][] = [["running", "green"], ["building", "amber"], ["starting", "amber"], ["stopped", "red"], ["failed", "red"]];
    await show(() => online(...expected.map(([s]) => app(s, { status: s, running: s === "running" }))));
    for (const [status, tone] of expected) {
      expect(dot(status).getAttribute("data-state"), status).toBe(status);
      expect(dot(status).getAttribute("data-tone"), status).toBe(tone);
    }
  });

  it("a failed row shows the launcher's output under it", async () => {
    await show(() => online(app("hoard", { status: "failed", output: "error TS2304: cannot find name 'x'" })));
    expect(within(row("hoard")).getByTestId("build-output").textContent).toContain("cannot find name 'x'");
  });
});

describe("S13 builds section: buttons", () => {
  it("Start only when stopped or failed; Stop only while building, starting or running; Open only while running", async () => {
    const cases: [BuildApp["status"], boolean, boolean, boolean][] = [
      ["stopped", true, false, false],
      ["failed", true, false, false],
      ["building", false, true, false],
      ["starting", false, true, false],
      ["running", false, true, true],
    ];
    await show(() => online(...cases.map(([s]) => app(s, { status: s, running: s === "running" }))));
    for (const [s, start, stop, open] of cases) {
      const r = within(row(s));
      expect((r.getByRole("button", { name: `Start ${s}` }) as HTMLButtonElement).disabled, `Start ${s}`).toBe(!start);
      expect((r.getByRole("button", { name: `Stop ${s}` }) as HTMLButtonElement).disabled, `Stop ${s}`).toBe(!stop);
      expect((r.getByRole("button", { name: `Open ${s}` }) as HTMLButtonElement).disabled, `Open ${s}`).toBe(!open);
    }
  });

  it("Start and Stop call the backend with the name only, then refresh the status straight away", async () => {
    let status: BuildApp["status"] = "stopped";
    const { backend } = await show(() => online(app("hoard", { status, running: status === "running" })));
    const before = backend.status.mock.calls.length;
    status = "building";
    await act(async () => void fireEvent.click(within(row("hoard")).getByRole("button", { name: "Start hoard" })));
    await flush();
    expect(backend.start).toHaveBeenCalledTimes(1);
    expect(backend.start).toHaveBeenCalledWith("hoard");
    expect(backend.status.mock.calls.length).toBeGreaterThan(before);
    expect(dot("hoard").getAttribute("data-state")).toBe("building");

    status = "running";
    await act(async () => void (await vi.advanceTimersByTimeAsync(2100)));
    expect(dot("hoard").getAttribute("data-tone")).toBe("green");
    const mid = backend.status.mock.calls.length;
    status = "stopped";
    await act(async () => void fireEvent.click(within(row("hoard")).getByRole("button", { name: "Stop hoard" })));
    await flush();
    expect(backend.stop).toHaveBeenCalledWith("hoard");
    expect(backend.stop.mock.calls[0]).toEqual(["hoard"]);
    expect(backend.status.mock.calls.length).toBeGreaterThan(mid);
    expect(dot("hoard").getAttribute("data-tone")).toBe("red");
  });

  it("Open calls onOpen with the row once; the URL is http://localhost:<port><path>", async () => {
    const hoard = app("hoard", { status: "running", running: true, port: 4401, path: "/hoard/" });
    const { onOpen } = await show(() => online(hoard));
    await act(async () => void fireEvent.click(within(row("hoard")).getByRole("button", { name: "Open hoard" })));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0][0]).toMatchObject({ name: "hoard", port: 4401, path: "/hoard/" });
    expect(buildUrl(hoard)).toBe("http://localhost:4401/hoard/");
  });

  it("a web:false row shows its note instead of buttons", async () => {
    await show(() => online(app("netting", { web: false, note: "no web build yet (desktop app only)", version: null })));
    expect(within(row("netting")).getByTestId("build-note").textContent).toBe("no web build yet (desktop app only)");
    expect(within(row("netting")).queryAllByRole("button")).toHaveLength(0);
    expect(dot("netting").getAttribute("data-tone")).toBe("red");
  });

  it("a Start that fails shows the message in an alert and keeps the rows", async () => {
    const backend = backendOf(() => online(app("hoard")));
    backend.start.mockRejectedValueOnce(new Error("Demo launcher is not running"));
    render(<BuildsPanel backend={backend} onOpen={vi.fn()} />);
    await flush();
    await act(async () => void fireEvent.click(within(row("hoard")).getByRole("button", { name: "Start hoard" })));
    await flush();
    expect(within(region()).getByRole("alert").textContent).toContain("Demo launcher is not running");
    expect(row("hoard")).toBeTruthy();
  });
});

describe("S13 builds section: polling and offline", () => {
  it("polls /status every 2 s while mounted and stops when unmounted", async () => {
    const backend = backendOf(() => online(app("hoard")));
    const { unmount } = render(<BuildsPanel backend={backend} onOpen={vi.fn()} />);
    await flush();
    expect(backend.status).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1900)));
    expect(backend.status).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(backend.status).toHaveBeenCalledTimes(2);
    await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
    expect(backend.status).toHaveBeenCalledTimes(4);
    unmount();
    await vi.advanceTimersByTimeAsync(6000);
    expect(backend.status).toHaveBeenCalledTimes(4);
  });

  it("offline: the ticket's message, no list, no buttons", async () => {
    await show(() => OFFLINE);
    expect(region().getAttribute("data-state")).toBe("offline");
    const msg = within(region()).getByRole("status");
    expect(msg.textContent!.replaceAll("`", "").replace(/\s+/g, " ").trim()).toBe(OFFLINE_TEXT);
    expect(within(region()).queryByRole("list", { name: "Builds" })).toBeNull();
    expect(within(region()).queryAllByRole("button")).toHaveLength(0);
  });

  it("goes offline when a later poll fails, and online again when the launcher is back", async () => {
    let answer: BuildsStatus = online(app("hoard", { status: "running", running: true }));
    await show(() => answer);
    expect(region().getAttribute("data-state")).toBe("online");
    answer = OFFLINE;
    await act(async () => void (await vi.advanceTimersByTimeAsync(2100)));
    expect(region().getAttribute("data-state")).toBe("offline");
    answer = online(app("hoard"));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2100)));
    expect(region().getAttribute("data-state")).toBe("online");
    expect(row("hoard")).toBeTruthy();
  });

  it("without a backend (no bridge, no fake) the section still shows, offline", async () => {
    render(<BuildsPanel backend={null} onOpen={vi.fn()} />);
    await flush();
    expect(region().getAttribute("data-state")).toBe("offline");
    expect(within(region()).getByRole("status").textContent).toContain("Demo launcher is not running on this PC.");
  });
});
