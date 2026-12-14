import type { APIRequestContext } from "@playwright/test";
import { fakePost } from "./pair";

// H13 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H13 test contract".

export const DISTILL_PATH = "/hoard/distill/";
export const DISTILL_MARKER = "Distill fake build";
export const NOT_INSTALLED = "Distill isn't installed on Netting yet";

/** Turn the fake Distill build on or off (off: every GET under /hoard/distill/ answers 404). */
export const setDistill = (request: APIRequestContext, installed: boolean) => fakePost(request, "/__fake/distill", { installed });

export type DistillLogEntry = { n: number; method: string; url: string; status: number | null; headers: Record<string, string> };
export async function distillLog(request: APIRequestContext): Promise<DistillLogEntry[]> {
  const r = await request.get("/__fake/distill-log");
  return ((await r.json()) as { requests: DistillLogEntry[] }).requests;
}
