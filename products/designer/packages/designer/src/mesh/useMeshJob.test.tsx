import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeshProvider, MeshTaskStatus } from "../host";
import { FakeMeshProvider } from "./fake";
import { MeshJobStatus } from "./MeshJobStatus";
import { useMeshJob, type MeshJob } from "./useMeshJob";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Lets timers and the promises they start run. */
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useMeshJob", () => {
  it("is idle without a provider or task", () => {
    const { result } = renderHook(() => useMeshJob(null, "fake-1"));
    expect(result.current).toEqual({ taskId: null, state: "idle", progress: 0, error: null, done: false });
  });

  it("polls the fake provider until the task succeeds, then stops", async () => {
    vi.useFakeTimers();
    const provider = new FakeMeshProvider({ delayMs: 1500 });
    const status = vi.spyOn(provider, "status");
    const taskId = await provider.generate({ prompt: "conveyor" });
    const { result } = renderHook(() => useMeshJob(provider, taskId, { intervalMs: 500 }));
    expect(result.current).toMatchObject({ taskId, state: "pending", progress: 0, done: false });
    await tick(500);
    expect(result.current).toMatchObject({ state: "in_progress", progress: 33, done: false });
    await tick(500);
    expect(result.current).toMatchObject({ state: "in_progress", progress: 66 });
    await tick(500);
    expect(result.current).toEqual({ taskId, state: "succeeded", progress: 100, error: null, done: true });
    const calls = status.mock.calls.length;
    await tick(5000);
    expect(status.mock.calls.length).toBe(calls);
  });

  it("reports a failed task's error", async () => {
    vi.useFakeTimers();
    const provider: Pick<MeshProvider, "status"> = {
      status: async (id): Promise<MeshTaskStatus> => ({ id, state: "failed", progress: 20, error: "Prompt was rejected" }),
    };
    const { result } = renderHook(() => useMeshJob(provider, "t1"));
    await tick(0);
    expect(result.current).toEqual({ taskId: "t1", state: "failed", progress: 20, error: "Prompt was rejected", done: true });
  });

  it("retries failed status calls, then gives up after maxErrors", async () => {
    vi.useFakeTimers();
    const status = vi.fn(async (): Promise<MeshTaskStatus> => {
      throw new Error("Local store: 502");
    });
    const provider = { status }; // stable identity: a new provider restarts polling
    const { result } = renderHook(() => useMeshJob(provider, "t1", { intervalMs: 100, maxErrors: 3 }));
    await tick(0);
    expect(result.current).toMatchObject({ state: "pending", done: false });
    await tick(200);
    expect(status).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ state: "failed", error: "Local store: 502", done: true });
    await tick(1000);
    expect(status).toHaveBeenCalledTimes(3);
  });

  it("starts over for a new task id and stops polling on unmount", async () => {
    vi.useFakeTimers();
    const provider = new FakeMeshProvider({ delayMs: 1000 });
    const first = await provider.generate({ prompt: "conveyor" });
    await tick(1000);
    const { result, rerender, unmount } = renderHook(({ id }) => useMeshJob(provider, id, { intervalMs: 100 }), { initialProps: { id: first } });
    await tick(0);
    expect(result.current).toMatchObject({ taskId: first, state: "succeeded" });
    const second = await provider.refine({ taskId: first });
    rerender({ id: second });
    expect(result.current).toMatchObject({ taskId: second, state: "pending", progress: 0, done: false });
    const status = vi.spyOn(provider, "status");
    unmount();
    await tick(1000);
    expect(status).not.toHaveBeenCalled();
  });
});

describe("MeshJobStatus", () => {
  const job = (patch: Partial<MeshJob>): MeshJob => ({ taskId: "t1", state: "in_progress", progress: 42, error: null, done: false, ...patch });

  it("shows progress while running", () => {
    render(<MeshJobStatus job={job({})} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Generating mesh 42%");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("progressbar", { name: "Mesh progress" }).getAttribute("value")).toBe("42");
  });

  it("shows the result and any error when done, and nothing when idle", () => {
    const { rerender, container } = render(<MeshJobStatus job={job({ state: "succeeded", progress: 100, done: true })} />);
    expect(screen.getByRole("status").textContent).toBe("Mesh ready");
    expect(screen.queryByRole("progressbar")).toBeNull();
    rerender(<MeshJobStatus job={job({ state: "failed", error: "Prompt was rejected", done: true })} />);
    expect(screen.getByRole("status").textContent).toBe("Mesh failedPrompt was rejected");
    rerender(<MeshJobStatus job={job({ taskId: null, state: "idle" })} />);
    expect(container.innerHTML).toBe("");
  });
});
