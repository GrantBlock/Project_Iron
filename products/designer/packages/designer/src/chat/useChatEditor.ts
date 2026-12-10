"use client";

// Runs the chat editor's side effects for the Designer: sends the request in flight to the host's
// chat client, starts the mesh jobs a reply asks for, and turns a finished job's GLB into a new
// version. The state changes themselves are in reduce.ts.
import { useCallback, useEffect, useRef, type Dispatch } from "react";
import type { DesignerHost } from "../host";
import type { MeshJob } from "../mesh/useMeshJob";
import type { DesignerAction, DesignerUiState } from "../state";
import { partsFromGlb } from "./glb-parts";
import type { ChatMeshJob } from "./reduce";
import { validateChatResult } from "./validate";

/** A short message for the thread from any error. */
export function errorText(caught: unknown, fallback: string): string {
  const message = caught instanceof Error ? caught.message.trim() : "";
  return message ? message.slice(0, 300) : fallback;
}

export interface ChatEditor {
  /** Call once when a mesh job's polling is done (succeeded, failed or gave up). */
  onJobSettled(job: ChatMeshJob, mesh: MeshJob): void;
}

export function useChatEditor(host: DesignerHost, ui: DesignerUiState, dispatch: Dispatch<DesignerAction>): ChatEditor {
  const outbox = ui.outbox;

  // The request in flight: answered by the host's chat client (recorded replies or Claude).
  useEffect(() => {
    if (!outbox) return;
    const controller = new AbortController();
    let live = true;
    (async () => {
      try {
        const result = validateChatResult(await host.getChatClient().send(outbox.request, { signal: controller.signal }));
        if (live) dispatch({ type: "reply", result });
      } catch (caught) {
        if (live) dispatch({ type: "replyFailed", error: errorText(caught, "The chat did not answer") });
      }
    })();
    return () => {
      live = false;
      controller.abort();
    };
  }, [host, outbox, dispatch]);

  // Mesh jobs to start: each one once (a ref, so a re-run effect does not start it twice).
  const started = useRef(new Set<string>());
  useEffect(() => {
    for (const job of ui.jobs) {
      if (job.status !== "starting" || started.current.has(job.id)) continue;
      started.current.add(job.id);
      const provider = host.getMeshProvider();
      const call = job.sourceTaskId ? provider.refine({ taskId: job.sourceTaskId, prompt: job.prompt }) : provider.generate({ prompt: job.prompt });
      call.then(
        (taskId) => dispatch({ type: "jobStarted", jobId: job.id, taskId }),
        (caught) => dispatch({ type: "jobFailed", jobId: job.id, error: errorText(caught, "Could not start the mesh job") }),
      );
    }
  }, [host, ui.jobs, dispatch]);

  // A finished job: download its GLB, read its parts, add the version.
  const settled = useRef(new Set<string>());
  const onJobSettled = useCallback(
    (job: ChatMeshJob, mesh: MeshJob) => {
      const jobId = job.id;
      if (!job.taskId || settled.current.has(jobId)) return;
      settled.current.add(jobId);
      if (mesh.state !== "succeeded") {
        dispatch({ type: "jobFailed", jobId, error: mesh.error ?? (mesh.state === "canceled" ? "The mesh job was canceled" : "The mesh job failed") });
        return;
      }
      host
        .getMeshProvider()
        .downloadGlb(job.taskId)
        .then((glb) => {
          const { parts, size } = partsFromGlb(glb);
          dispatch({ type: "jobDone", jobId, parts, size, glb });
        })
        .catch((caught) => dispatch({ type: "jobFailed", jobId, error: errorText(caught, "Could not read the finished mesh") }));
    },
    [host, dispatch],
  );

  return { onJobSettled };
}
