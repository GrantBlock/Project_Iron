// S13 review round 1 (Hrongar): the section never piles up /status calls, and Start stays disabled until the new
// status has arrived.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildApp, BuildsStatus } from "../native/builds/service";
import { BuildsPanel } from "./BuildsPanel";

const app = (over: Partial<BuildApp> = {}): BuildApp => ({ name: "hoard", folder: "products/hoard/app", port: 4401, path: "/", node: "[pc-1]", web: true, note: null, version: "0.1.0", branch: "development", running: false, status: "stopped", output: "", ...over });
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const startBtn = () => within(screen.getByRole("region", { name: "Project Iron builds" })).getByRole("button", { name: "Start hoard" }) as HTMLButtonElement;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("S13 r1 builds section", () => {
  it("skips poll ticks while a /status call is still pending", async () => {
    const pending: ((s: BuildsStatus) => void)[] = [];
    const backend = { status: vi.fn(() => new Promise<BuildsStatus>((r) => pending.push(r))), start: vi.fn(), stop: vi.fn() };
    render(<BuildsPanel backend={backend} onOpen={vi.fn()} />);
    await flush();
    expect(backend.status).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(backend.status).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]({ online: true, apps: [app()] }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(backend.status).toHaveBeenCalledTimes(2);
  });

  it("Start stays disabled until the status after it has arrived; a second click starts nothing", async () => {
    let status: BuildApp["status"] = "stopped";
    let release: (() => void) | null = null;
    const backend = {
      status: vi.fn(async () => {
        if (status !== "stopped") await new Promise<void>((r) => (release = r));
        return { online: true, apps: [app({ status })] };
      }),
      start: vi.fn(async () => {
        status = "building";
        return { name: "hoard", status };
      }),
      stop: vi.fn(),
    };
    render(<BuildsPanel backend={backend} onOpen={vi.fn()} />);
    await flush();
    await act(async () => void fireEvent.click(startBtn()));
    await flush();
    expect(backend.start).toHaveBeenCalledTimes(1);
    // the call answered, the status after it has not: still disabled
    expect(startBtn().disabled).toBe(true);
    await act(async () => void fireEvent.click(startBtn()));
    expect(backend.start).toHaveBeenCalledTimes(1);
    await act(async () => release!());
    await flush();
    expect(within(screen.getByRole("listitem")).getByTestId("build-dot").getAttribute("data-state")).toBe("building");
    expect(startBtn().disabled).toBe(true);
  });
});
