"use client";

// A small status line for one mesh job: what it is doing, a progress bar and any error.
// Not mounted yet: D07 puts it in the chat thread (keeps D03's layout work free of clashes).
import type { MeshJob } from "./useMeshJob";

const LABEL: Record<MeshJob["state"], string> = {
  idle: "No mesh job",
  pending: "Mesh queued",
  in_progress: "Generating mesh",
  succeeded: "Mesh ready",
  failed: "Mesh failed",
  canceled: "Mesh canceled",
};

export interface MeshJobStatusProps {
  job: MeshJob;
}

export function MeshJobStatus({ job }: MeshJobStatusProps) {
  if (job.state === "idle") return null;
  const running = !job.done;
  return (
    <div className="de-job" role="status" data-designer="mesh-job" data-state={job.state} aria-busy={running}>
      <span className="de-job-label">
        {LABEL[job.state]}
        {running ? ` ${job.progress}%` : null}
      </span>
      {running ? (
        <progress className="de-job-bar" max={100} value={job.progress} aria-label="Mesh progress">
          {job.progress}%
        </progress>
      ) : null}
      {job.error ? <span className="de-job-error">{job.error}</span> : null}
    </div>
  );
}
