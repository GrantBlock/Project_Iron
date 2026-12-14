// The fake mesh provider for Demo mode (no Meshy key, or still the placeholder) and for tests.
// It makes no network call: a task "runs" for `delayMs` (pending, then in_progress with rising
// progress), then succeeds with a sample GLB built in code (samples.ts), marked as a sample.
import type { GenerateMeshInput, MeshProvider, MeshTaskStatus, RefineMeshInput } from "../host";
import { checkPrompt, checkTaskId, MeshProviderError } from "./errors";
import { sampleGlb, sampleKindFor, type SampleKind } from "./samples";

export interface FakeMeshProviderOptions {
  /** How long each task runs, in ms (default 1,500; tests use 0 or fake timers). */
  delayMs?: number;
  /** Clock in ms (default Date.now, which Vitest's fake timers replace). */
  now?: () => number;
  /** Tasks kept in memory; the oldest are dropped past this (default 200). */
  maxTasks?: number;
}

export const FAKE_MESH_DELAY_MS = 1500;

interface FakeTask {
  kind: SampleKind;
  prompt: string;
  startedAt: number;
  refinedFrom?: string;
  glb?: Uint8Array;
}

export class FakeMeshProvider implements MeshProvider {
  readonly name = "fake";
  readonly demo = true;
  readonly #tasks = new Map<string, FakeTask>();
  readonly #delayMs: number;
  readonly #now: () => number;
  readonly #maxTasks: number;
  #count = 0;

  constructor(options: FakeMeshProviderOptions = {}) {
    this.#delayMs = Math.max(0, options.delayMs ?? FAKE_MESH_DELAY_MS);
    this.#now = options.now ?? (() => Date.now());
    this.#maxTasks = Math.max(1, options.maxTasks ?? 200);
  }

  async generate(input: GenerateMeshInput): Promise<string> {
    const prompt = checkPrompt(input?.prompt);
    return this.#start({ kind: sampleKindFor(prompt), prompt, startedAt: this.#now() });
  }

  async refine(input: RefineMeshInput): Promise<string> {
    const source = checkTaskId(input?.taskId);
    const prompt = checkPrompt(input?.prompt, { optional: true });
    const task = this.#task(source);
    if (this.#state(task).state !== "succeeded") throw new MeshProviderError("The task to refine has not finished", "not_ready");
    return this.#start({ kind: task.kind, prompt: prompt || task.prompt, startedAt: this.#now(), refinedFrom: source });
  }

  async status(taskId: string): Promise<MeshTaskStatus> {
    const id = checkTaskId(taskId);
    return { id, ...this.#state(this.#task(id)) };
  }

  async downloadGlb(taskId: string): Promise<Uint8Array> {
    const task = this.#task(checkTaskId(taskId));
    if (this.#state(task).state !== "succeeded") throw new MeshProviderError("The mesh is not ready yet", "not_ready");
    task.glb ??= sampleGlb(task.kind, {
      prompt: task.prompt,
      ...(task.refinedFrom ? { refinedFrom: task.refinedFrom } : {}),
    });
    return task.glb.slice();
  }

  #start(task: FakeTask): string {
    this.#count += 1;
    const id = `fake-${this.#count.toString(36)}-${randomPart()}`;
    this.#tasks.set(id, task);
    while (this.#tasks.size > this.#maxTasks) this.#tasks.delete(this.#tasks.keys().next().value as string);
    return id;
  }

  #task(id: string): FakeTask {
    const task = this.#tasks.get(id);
    if (!task) throw new MeshProviderError("No such mesh task", "not_found");
    return task;
  }

  #state(task: FakeTask): Omit<MeshTaskStatus, "id"> {
    const elapsed = this.#now() - task.startedAt;
    if (elapsed >= this.#delayMs) return { state: "succeeded", progress: 100 };
    if (elapsed <= 0) return { state: "pending", progress: 0 };
    return { state: "in_progress", progress: Math.min(99, Math.floor((elapsed / this.#delayMs) * 100)) };
  }
}

/** 12 random base-36 characters (Web Crypto, in Node and the browser). */
function randomPart(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}
