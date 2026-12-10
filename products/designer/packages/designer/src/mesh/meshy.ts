// UNVERIFIED until the first real call (RUN.md): written from Meshy's public v2 Text to 3D API
// docs; the cloud environment cannot reach docs.meshy.ai or api.meshy.ai, and the night run makes
// no paid calls. Check every field below against the docs and one real call before relying on it.
//
// Server only: it holds the key. Never import it into client code, never log the key; every
// error message is checked so the key never appears in it.
//
//   POST {base}/openapi/v2/text-to-3d   {mode: "preview", prompt}                 -> {result: id}
//   POST {base}/openapi/v2/text-to-3d   {mode: "refine", preview_task_id, ...}    -> {result: id}
//   GET  {base}/openapi/v2/text-to-3d/{id}
//        -> {id, status: PENDING|IN_PROGRESS|SUCCEEDED|FAILED|CANCELED, progress, model_urls: {glb}, task_error: {message}}
//   GET  model_urls.glb (a signed asset URL: no Authorization header is sent to it; only https on
//        an allowed host, default port, no user info, no redirects, so the server cannot be steered
//        to fetch another address)
import type { GenerateMeshInput, MeshProvider, MeshTaskState, MeshTaskStatus, RefineMeshInput } from "../host";
import { isPlaceholderKey } from "../keys";
import { checkPrompt, checkTaskId, isMeshTaskId, MeshProviderError, type MeshErrorCode } from "./errors";
import { GlbError, parseGlb } from "./glb";

export const MESHY_BASE_URL = "https://api.meshy.ai";
const TEXT_TO_3D = "/openapi/v2/text-to-3d";
/** Largest GLB downloaded (A: the local store's 50 MB cap). */
export const MESHY_MAX_GLB_BYTES = 50 * 1024 * 1024;
/** Hosts the GLB may be downloaded from, each with its subdomains (A: unverified, RUN.md). */
export const MESHY_GLB_HOSTS: readonly string[] = ["assets.meshy.ai"];
const URL_REFUSED = "Meshy gave a GLB URL that is not allowed";

/** Key-shaped text (Meshy or Anthropic), replaced before any upstream text reaches the browser. */
const KEY_SHAPED = /msy_[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}/g;

/** `text` with `key` and anything key-shaped replaced by "[redacted]". */
export function redactSecrets(text: string, key = ""): string {
  const withoutKey = key.length >= 4 ? text.split(key).join("[redacted]") : text;
  return withoutKey.replace(KEY_SHAPED, "[redacted]");
}

/**
 * The URL when it is https on the default port, without user info, and its host is one of
 * `hosts` or a subdomain of one; else null.
 */
export function allowedGlbUrl(raw: string, hosts: readonly string[]): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const ok = hosts.some((allowed) => {
    const a = allowed.toLowerCase();
    return a !== "" && (host === a || host.endsWith(`.${a}`));
  });
  return ok ? url : null;
}

export interface MeshyProviderOptions {
  /** MESHY_API_KEY from the server's environment. */
  apiKey: string;
  /** HTTP client (default: the global fetch). Tests pass a mock; CI never reaches api.meshy.ai. */
  fetch?: typeof fetch;
  /** API origin (default https://api.meshy.ai). */
  baseUrl?: string;
  /** Timeout of each API call in ms (default 30 s, A). */
  timeoutMs?: number;
  /** Timeout of the GLB download in ms (default 120 s, A). */
  downloadTimeoutMs?: number;
  /** Largest GLB accepted (default 50 MB, A). */
  maxGlbBytes?: number;
  /** Hosts (and their subdomains) the GLB may come from (default MESHY_GLB_HOSTS, A). */
  glbHosts?: readonly string[];
}

const STATES: Record<string, MeshTaskState> = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  SUCCEEDED: "succeeded",
  FAILED: "failed",
  CANCELED: "canceled",
  EXPIRED: "failed", // (A) listed for some Meshy tasks; treated as failed
};

interface MeshyTask {
  id?: unknown;
  status?: unknown;
  progress?: unknown;
  model_urls?: { glb?: unknown } | null;
  task_error?: { message?: unknown } | null;
}

export class MeshyProvider implements MeshProvider {
  readonly name = "meshy";
  readonly demo = false;
  // Private fields: the key is not an own enumerable property, so it never shows in JSON or logs.
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;
  readonly #base: string;
  readonly #timeoutMs: number;
  readonly #downloadTimeoutMs: number;
  readonly #maxGlbBytes: number;
  readonly #glbHosts: readonly string[];

  constructor(options: MeshyProviderOptions) {
    if (isPlaceholderKey(options.apiKey)) {
      throw new MeshProviderError("MeshyProvider needs a real MESHY_API_KEY; use selectMeshProvider", "unauthorized");
    }
    this.#apiKey = options.apiKey.trim();
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#base = (options.baseUrl ?? MESHY_BASE_URL).replace(/\/+$/, "");
    this.#timeoutMs = options.timeoutMs ?? 30_000;
    this.#downloadTimeoutMs = options.downloadTimeoutMs ?? 120_000;
    this.#maxGlbBytes = options.maxGlbBytes ?? MESHY_MAX_GLB_BYTES;
    this.#glbHosts = [...(options.glbHosts ?? MESHY_GLB_HOSTS)];
  }

  async generate(input: GenerateMeshInput): Promise<string> {
    const prompt = checkPrompt(input?.prompt);
    return taskIdFrom(await this.#call("generate", "POST", TEXT_TO_3D, { mode: "preview", prompt }));
  }

  async refine(input: RefineMeshInput): Promise<string> {
    const taskId = checkTaskId(input?.taskId);
    const prompt = checkPrompt(input?.prompt, { optional: true });
    // (A) texture_prompt is the refine pass's optional guidance.
    const body = { mode: "refine", preview_task_id: taskId, ...(prompt ? { texture_prompt: prompt } : {}) };
    return taskIdFrom(await this.#call("refine", "POST", TEXT_TO_3D, body));
  }

  async status(taskId: string): Promise<MeshTaskStatus> {
    const id = checkTaskId(taskId);
    const status = toStatus(id, await this.#task(id));
    // task_error text goes to the browser: never with a key in it.
    if (status.error) status.error = redactSecrets(status.error, this.#apiKey);
    return status;
  }

  async downloadGlb(taskId: string): Promise<Uint8Array> {
    const id = checkTaskId(taskId);
    // Ask for the task again: model URLs are signed and expire, so use a fresh one.
    const task = await this.#task(id);
    const status = toStatus(id, task);
    if (status.state !== "succeeded") throw new MeshProviderError("The mesh is not ready yet", "not_ready");
    const raw = typeof task.model_urls?.glb === "string" ? task.model_urls.glb.trim() : "";
    if (raw === "") throw new MeshProviderError("Meshy gave no GLB URL for the task", "upstream");
    // SSRF guard: only an allowed asset host; the message never echoes the URL.
    const url = allowedGlbUrl(raw, this.#glbHosts);
    if (!url) throw new MeshProviderError(URL_REFUSED, "upstream");
    // redirect "error": a redirect from the asset host cannot send the server elsewhere.
    const init: RequestInit = { method: "GET", redirect: "error" };
    const bytes = await this.#send("download", url.href, init, this.#downloadTimeoutMs, false, (response) =>
      readCapped(response, this.#maxGlbBytes),
    );
    try {
      parseGlb(bytes);
    } catch (caught) {
      if (caught instanceof GlbError) throw new MeshProviderError("Meshy's model is not a valid GLB file", "upstream");
      throw caught;
    }
    return bytes;
  }

  async #task(id: string): Promise<MeshyTask> {
    const task = (await this.#call("status", "GET", `${TEXT_TO_3D}/${encodeURIComponent(id)}`)) as MeshyTask;
    if (!task || typeof task !== "object") throw new MeshProviderError("Meshy answered with no task", "upstream");
    return task;
  }

  /** One JSON call to the API with the key. */
  #call(what: string, method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const init: RequestInit = {
      method,
      headers: {
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
    return this.#send(what, `${this.#base}${path}`, init, this.#timeoutMs, true, async (response) => {
      try {
        return (await response.json()) as unknown;
      } catch {
        throw new MeshProviderError(`Meshy ${what}: the answer is not JSON`, "upstream");
      }
    });
  }

  /**
   * Sends a request with a timeout that covers reading the body too, and turns HTTP and network
   * failures into MeshProviderErrors. `withKey` adds the Authorization header (API calls only).
   */
  async #send<T>(
    what: string,
    url: string,
    init: RequestInit,
    timeoutMs: number,
    withKey: boolean,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = new Headers(init.headers);
    if (withKey) headers.set("authorization", `Bearer ${this.#apiKey}`);
    try {
      const response = await this.#fetch(url, { ...init, headers, signal: controller.signal });
      // With redirect "error" a redirect must never be followed; refuse one a fetch handed back.
      const redirect = response.redirected || response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400);
      if (init.redirect === "error" && redirect) throw new MeshProviderError(URL_REFUSED, "upstream");
      if (!response.ok) throw await httpError(what, response);
      return await read(response);
    } catch (caught) {
      if (caught instanceof MeshProviderError) throw this.#redact(caught);
      if (controller.signal.aborted) throw new MeshProviderError(`Meshy ${what} timed out after ${timeoutMs} ms`, "timeout");
      throw new MeshProviderError(`Meshy ${what}: could not reach Meshy`, "network");
    } finally {
      clearTimeout(timer);
    }
  }

  /** The same error with the key replaced, in case an upstream message ever echoes it. */
  #redact(error: MeshProviderError): MeshProviderError {
    const message = redactSecrets(error.message, this.#apiKey);
    return message === error.message ? error : new MeshProviderError(message, error.code);
  }
}

function taskIdFrom(body: unknown): string {
  const id = (body as { result?: unknown } | null)?.result;
  if (!isMeshTaskId(id)) {
    throw new MeshProviderError("Meshy answered without a task id", "upstream");
  }
  return id;
}

function toStatus(id: string, task: MeshyTask): MeshTaskStatus {
  const state = typeof task.status === "string" ? STATES[task.status.toUpperCase()] : undefined;
  if (!state) throw new MeshProviderError("Meshy answered with an unknown task status", "upstream");
  const raw = typeof task.progress === "number" && Number.isFinite(task.progress) ? task.progress : 0;
  const progress = state === "succeeded" ? 100 : Math.max(0, Math.min(100, Math.round(raw)));
  const status: MeshTaskStatus = { id, state, progress };
  if (state === "failed" || state === "canceled") {
    const message = typeof task.task_error?.message === "string" ? task.task_error.message.trim() : "";
    status.error = message ? clip(message) : state === "canceled" ? "The task was canceled" : "The task failed";
  }
  return status;
}

const clip = (text: string) => (text.length > 200 ? `${text.slice(0, 200)}…` : text);

const HTTP: Record<number, [MeshErrorCode, string]> = {
  401: ["unauthorized", "Meshy rejected the API key (401). Check MESHY_API_KEY on the server."],
  402: ["payment_required", "Meshy needs payment (402): no credits left, or the plan has no API access."],
  403: ["unauthorized", "Meshy refused the request (403)."],
  404: ["not_found", "Meshy has no such task (404)."],
  429: ["rate_limited", "Meshy's rate limit or task limit was reached (429). Try again shortly."],
};

async function httpError(what: string, response: Response): Promise<MeshProviderError> {
  const known = HTTP[response.status];
  if (known) return new MeshProviderError(`Meshy ${what}: ${known[1]}`, known[0]);
  if (response.status >= 500) {
    return new MeshProviderError(`Meshy ${what}: Meshy's server failed (${response.status}). Try again later.`, "upstream");
  }
  // Other 4xx: pass Meshy's own message on (clipped; redacted by the caller).
  let detail = "";
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body?.message === "string") detail = `: ${clip(body.message)}`;
  } catch {
    // no JSON body
  }
  return new MeshProviderError(`Meshy ${what} was refused (${response.status})${detail}`, response.status === 400 ? "invalid_input" : "upstream");
}

/** The response body, or an error once it passes `max` bytes. */
async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > max) throw new MeshProviderError("Meshy's model is too large", "upstream");
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new MeshProviderError("Meshy's model is too large", "upstream");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
