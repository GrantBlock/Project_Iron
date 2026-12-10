// The chat editor's part of the Designer's reducer (pure): sending a message, applying the
// reply's operations, the error state and retry, and mesh jobs from start to the version they add.
import { formatSize, nextAlternativeName, type DesignPart, type DesignVersion, type SizeMm } from "../design";
import type { DesignerUiState } from "../state";
import { applyChatResult, buildChatRequest, chatContext, nextVersionId, type MeshJobRequest } from "./apply";
import type { ChatRequest, ChatResult } from "./types";

/** A chat request in flight (or failed): what was sent and the version it started from. */
export interface ChatOutbox {
  request: ChatRequest;
  fromId: string;
}

/** A mesh job a reply started. */
export interface ChatMeshJob extends MeshJobRequest {
  /** Local id, e.g. "job-1"; the message showing its status carries it. */
  id: string;
  /** The provider's task id once started. */
  taskId: string | null;
  status: "starting" | "running" | "done" | "failed";
  error: string | null;
}

export type ChatAction =
  | { type: "reply"; result: ChatResult }
  | { type: "replyFailed"; error: string }
  | { type: "retry" }
  | { type: "dismissError" }
  | { type: "jobStarted"; jobId: string; taskId: string }
  | { type: "jobFailed"; jobId: string; error: string }
  | { type: "jobDone"; jobId: string; parts: DesignPart[]; size: SizeMm; glb?: Uint8Array };

/** The state after the user sends `text` (the caller checked `canSend`). */
export function sendMessage(s: DesignerUiState, text: string, from: DesignVersion | undefined): DesignerUiState {
  const message = text.trim();
  const history = s.design.messages.map((m) => ({ role: m.role, text: m.text }));
  const outbox = from ? { request: buildChatRequest(chatContext(s.design, from, s.selected, s.hidden), history, message), fromId: from.id } : null;
  return {
    ...s,
    tab: "chat",
    busy: outbox !== null,
    outbox,
    failed: null,
    design: { ...s.design, messages: [...s.design.messages, { role: "user", text: message }] },
  };
}

export function chatReducer(s: DesignerUiState, a: ChatAction): DesignerUiState {
  switch (a.type) {
    case "reply": {
      if (!s.busy || !s.outbox) return s;
      const applied = applyChatResult(s.design, s.outbox.fromId, a.result);
      const base = s.jobs.length;
      const jobs: ChatMeshJob[] = applied.jobs.map((j, i) => ({ ...j, id: `job-${base + i + 1}`, taskId: null, status: "starting", error: null }));
      const messages = [
        ...applied.design.messages,
        { role: "assistant" as const, text: applied.message, ...(jobs[0] ? { jobId: jobs[0].id } : {}) },
        ...jobs.slice(1).map((j) => ({ role: "assistant" as const, text: `Another mesh: ${j.prompt}`, jobId: j.id })),
      ];
      return { ...s, busy: false, outbox: null, design: { ...applied.design, messages }, jobs: [...s.jobs, ...jobs] };
    }
    case "replyFailed":
      if (!s.busy || !s.outbox) return s;
      return { ...s, busy: false, outbox: null, failed: { ...s.outbox, error: a.error } };
    case "retry":
      if (s.busy || !s.failed) return s;
      return { ...s, busy: true, outbox: { request: s.failed.request, fromId: s.failed.fromId }, failed: null };
    case "dismissError":
      return s.failed ? { ...s, failed: null } : s;
    case "jobStarted":
      return updateJob(s, a.jobId, (j) => (j.status === "starting" ? { ...j, taskId: a.taskId, status: "running" } : j));
    case "jobFailed":
      return updateJob(s, a.jobId, (j) => (j.status === "starting" || j.status === "running" ? { ...j, status: "failed", error: a.error } : j));
    case "jobDone": {
      const job = s.jobs.find((j) => j.id === a.jobId);
      if (!job || job.status !== "running" || !job.taskId) return s;
      const from = job.fromVersionId ? s.design.versions.find((v) => v.id === job.fromVersionId) : undefined;
      const name = nextAlternativeName(s.design.versions.length);
      const note = job.kind === "refine" && from ? `Refined from ${from.name}` : from ? `New mesh from ${from.name}` : "Generated mesh";
      const version: DesignVersion = { id: nextVersionId(s.design), name, note, parts: a.parts, size: a.size, mesh: { taskId: job.taskId } };
      // The viewer draws the finished mesh (D04's GLB model).
      if (a.glb) version.model = { kind: "glb", glb: a.glb };
      const next = updateJob(s, a.jobId, (j) => ({ ...j, status: "done" }));
      return {
        ...next,
        design: {
          ...next.design,
          versions: [...next.design.versions, version],
          messages: [...next.design.messages, { role: "assistant", text: `${name} is ready: ${note.charAt(0).toLowerCase()}${note.slice(1)}, ${formatSize(a.size)}.` }],
        },
      };
    }
  }
}

function updateJob(s: DesignerUiState, id: string, f: (j: ChatMeshJob) => ChatMeshJob): DesignerUiState {
  let changed = false;
  const jobs = s.jobs.map((j) => {
    if (j.id !== id) return j;
    const next = f(j);
    changed ||= next !== j;
    return next;
  });
  return changed ? { ...s, jobs } : s;
}
