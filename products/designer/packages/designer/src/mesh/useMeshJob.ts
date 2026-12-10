"use client";

// Polls a mesh task until it is done and exposes its state, progress and error. D07 wires it into
// the chat (a "Generating…" message per job); MeshJobStatus shows it.
import { useEffect, useState } from "react";
import type { MeshProvider, MeshTaskState } from "../host";

export interface MeshJob {
  /** The task polled, or null when there is none. */
  taskId: string | null;
  /** "idle" without a task; then the provider's state. */
  state: MeshTaskState | "idle";
  /** 0 to 100. */
  progress: number;
  /** Why the task failed, or why polling stopped. */
  error: string | null;
  /** True once the task succeeded, failed or was canceled (or polling gave up). */
  done: boolean;
}

export interface UseMeshJobOptions {
  /** Time between status calls in ms (default 1,000, A). */
  intervalMs?: number;
  /** Status calls that may fail in a row before polling stops with an error (default 3). */
  maxErrors?: number;
}

const TERMINAL: ReadonlySet<MeshTaskState> = new Set(["succeeded", "failed", "canceled"]);

const IDLE: MeshJob = { taskId: null, state: "idle", progress: 0, error: null, done: false };

/**
 * Polls `provider.status(taskId)` every `intervalMs` until the task is done. Polling restarts when
 * the provider object changes, so pass a stable one (the host's, not a new literal per render).
 */
export function useMeshJob(
  provider: Pick<MeshProvider, "status"> | null,
  taskId: string | null,
  { intervalMs = 1000, maxErrors = 3 }: UseMeshJobOptions = {},
): MeshJob {
  // The job is stored with its task id, so a new task starts from "pending" without a reset.
  const [job, setJob] = useState<MeshJob>(IDLE);

  useEffect(() => {
    if (!provider || !taskId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let errors = 0;

    const poll = async () => {
      try {
        const status = await provider.status(taskId);
        if (!live) return;
        errors = 0;
        const done = TERMINAL.has(status.state);
        setJob({ taskId, state: status.state, progress: status.progress, error: status.error ?? null, done });
        if (!done) timer = setTimeout(poll, intervalMs);
      } catch (caught) {
        if (!live) return;
        errors += 1;
        if (errors >= maxErrors) {
          const message = caught instanceof Error ? caught.message : "Could not get the mesh status";
          setJob((last) => ({ ...(last.taskId === taskId ? last : pending(taskId)), state: "failed", error: message, done: true }));
        } else {
          timer = setTimeout(poll, intervalMs);
        }
      }
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [provider, taskId, intervalMs, maxErrors]);

  if (!provider || !taskId) return IDLE;
  return job.taskId === taskId ? job : pending(taskId);
}

function pending(taskId: string): MeshJob {
  return { taskId, state: "pending", progress: 0, error: null, done: false };
}
