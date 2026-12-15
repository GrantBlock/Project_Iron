"use client";

// The Chat tab's thread (D07): messages (always plain text), a mesh job's status under the message
// that started it, a "working" row while a reply is pending, and the error row with Retry.
import { useEffect, useLayoutEffect, useRef } from "react";
import type { DesignMessage } from "../design";
import type { MeshProvider } from "../host";
import { Icon } from "../layout/Icon";
import { MeshJobStatus } from "../mesh/MeshJobStatus";
import { useMeshJob, type MeshJob } from "../mesh/useMeshJob";
import type { ChatMeshJob } from "./reduce";

export interface ChatThreadProps {
  messages: readonly DesignMessage[];
  open: boolean;
  busy: boolean;
  /** The last failed request's error, or null. */
  error: string | null;
  jobs: readonly ChatMeshJob[];
  /** The host's mesh provider (a stable object), polled for running jobs. */
  meshProvider: Pick<MeshProvider, "status">;
  onJobSettled(job: ChatMeshJob, mesh: MeshJob): void;
  onRetry(): void;
  onDismiss(): void;
}

export function ChatThread({ messages, open, busy, error, jobs, meshProvider, onJobSettled, onRetry, onDismiss }: ChatThreadProps) {
  const pane = useRef<HTMLDivElement>(null);
  // Keep the newest message in sight, as the prototype does.
  useLayoutEffect(() => {
    const el = pane.current;
    if (el && open) el.scrollTop = el.scrollHeight;
  }, [messages, open, busy, error]);
  return (
    <div ref={pane} className="p8-pane de-scroll" tabIndex={0} role="log" aria-label="Design chat" hidden={!open}>
      <div className="p8-chat" aria-live="polite">
        {messages.map((m, i) => {
          const job = m.jobId ? jobs.find((j) => j.id === m.jobId) : undefined;
          return (
            <div key={i} className={`de-msg${m.role === "user" ? " is-user" : ""}`}>
              <span className="de-label">{m.role === "user" ? "You" : "[Assistant name]"}</span>
              <div className="de-msg-body">{m.text}</div>
              {m.reference ? (
                <span className="p8-chip-ref">
                  <Icon name="cube" />
                  <span>{m.reference}</span>
                </span>
              ) : null}
              {job ? <ChatJob job={job} provider={meshProvider} onSettled={onJobSettled} /> : null}
            </div>
          );
        })}
        {busy ? (
          <div className="de-msg de-msg-pending" data-designer="chat-busy">
            <span className="de-label">[Assistant name]</span>
            <div className="de-msg-body">Working on it…</div>
          </div>
        ) : null}
        {error ? (
          <div className="de-msg de-msg-error" role="alert" data-designer="chat-error">
            <span className="de-label">Not sent</span>
            <div className="de-msg-body">{error}</div>
            <div className="de-msg-actions">
              <button type="button" className="de-btn-text" onClick={onRetry}>
                Retry
              </button>
              <button type="button" className="de-btn-text" onClick={onDismiss}>
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const STARTING: MeshJob = { taskId: null, state: "pending", progress: 0, error: null, done: false };

/** One mesh job's status, polled while it runs; reports once when polling is done. */
function ChatJob({ job, provider, onSettled }: { job: ChatMeshJob; provider: Pick<MeshProvider, "status">; onSettled: ChatThreadProps["onJobSettled"] }) {
  const polled = useMeshJob(provider, job.status === "running" ? job.taskId : null);
  useEffect(() => {
    if (job.status === "running" && polled.done) onSettled(job, polled);
  }, [job, polled, onSettled]);

  let shown: MeshJob;
  if (job.status === "starting") shown = STARTING;
  else if (job.status === "failed") shown = { taskId: job.taskId, state: "failed", progress: 0, error: job.error, done: true };
  else if (job.status === "done") shown = { taskId: job.taskId, state: "succeeded", progress: 100, error: null, done: true };
  else shown = polled.taskId ? polled : STARTING;
  return <MeshJobStatus job={shown} />;
}
