// Errors and input checks shared by every MeshProvider (fake, Meshy, and the browser client of
// the host's route handlers). Safe in the browser: no key, no Node APIs.

/** Why a mesh call failed. The host maps it to an HTTP status with `meshErrorHttpStatus`. */
export type MeshErrorCode =
  | "invalid_input" // bad prompt or task id
  | "not_found" // no such task
  | "not_ready" // the task has not succeeded yet (download, refine)
  | "unauthorized" // the provider rejected the server's key (401)
  | "payment_required" // no credits, or the plan has no API access (402)
  | "rate_limited" // too many requests or tasks at once (429)
  | "upstream" // the provider's server failed (5xx) or answered something unexpected
  | "timeout" // no answer in time
  | "network"; // the provider could not be reached

export class MeshProviderError extends Error {
  override readonly name = "MeshProviderError";
  constructor(
    message: string,
    readonly code: MeshErrorCode,
  ) {
    super(message);
  }
}

/** Longest prompt accepted (A: Meshy's documented limit for Text to 3D is 600 characters). */
export const MAX_PROMPT_LENGTH = 600;

/** Task ids are 1 to 64 letters, digits, "-" or "_" (Meshy's are UUIDs; the fake's "fake-..."). */
const TASK_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isMeshTaskId(value: unknown): value is string {
  return typeof value === "string" && TASK_ID.test(value);
}

/** The task id, or an `invalid_input` error. */
export function checkTaskId(value: unknown): string {
  if (!isMeshTaskId(value)) throw new MeshProviderError("Invalid task id", "invalid_input");
  return value;
}

/** The trimmed prompt, or an `invalid_input` error when it is empty or too long. */
export function checkPrompt(value: unknown, { optional = false } = {}): string {
  const prompt = typeof value === "string" ? value.trim() : "";
  if (prompt === "" && optional && (value === undefined || typeof value === "string")) return "";
  if (typeof value !== "string" || prompt === "" || prompt.length > MAX_PROMPT_LENGTH) {
    throw new MeshProviderError(`Prompt must be 1 to ${MAX_PROMPT_LENGTH} characters`, "invalid_input");
  }
  return prompt;
}

/** HTTP status a host's route handler answers for a mesh error. */
export function meshErrorHttpStatus(code: MeshErrorCode): number {
  switch (code) {
    case "invalid_input":
      return 400;
    case "not_found":
      return 404;
    case "not_ready":
      return 409;
    case "payment_required":
      return 402;
    case "rate_limited":
      return 429;
    case "timeout":
      return 504;
    // The server's key or the provider failed: a gateway error, not the browser's fault.
    case "unauthorized":
    case "upstream":
    case "network":
      return 502;
  }
}
