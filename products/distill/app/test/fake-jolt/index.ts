// SPDX-License-Identifier: AGPL-3.0-only
// The fake Jolt (ISSUES 8, test/T8-CONTRACT.md "Fake Jolt"): a scripted stand-in for `jolt.resolveConflict`, the call
// the real Jolt answers through the Netting Agent later. Assign `resolveConflict` to `window.distill.jolt` and the app
// uses it instead of its in-app conflict window, which is the same behaviour with a UI. Definition: t8-fake-jolt.test.ts.
import { merge3, type MergePick } from "../../src/sync/merge";
import type { ConflictRequest, ConflictResolution } from "../../src/sync/types";

export type Answer = "copy" | "overwrite" | "close" | { choice: "merge"; picks?: MergePick[] } | ((req: ConflictRequest) => Answer);

export interface FakeJolt {
  resolveConflict(req: ConflictRequest): Promise<ConflictResolution | null>;
  /** Answers used once each, in order. */
  answer(...next: Answer[]): void;
  /** Copies of every request, in order (also of a call that had no answer). */
  readonly calls: ConflictRequest[];
}

export function createFakeJolt(): FakeJolt {
  const answers: Answer[] = [];
  const calls: ConflictRequest[] = [];
  const apply = (a: Answer, req: ConflictRequest): ConflictResolution | null => {
    if (typeof a === "function") return apply(a(req), req);
    if (a === "copy") return { choice: "copy", copyPath: req.suggestedCopyPath };
    if (a === "overwrite") return { choice: "overwrite" };
    if (a === "close") return null;
    return { choice: "merge", text: merge3(req.base, req.mine, req.theirs ?? req.mine).text(a.picks) };
  };
  return {
    calls,
    answer: (...next) => void answers.push(...next),
    async resolveConflict(req) {
      calls.push(JSON.parse(JSON.stringify(req)) as ConflictRequest);
      const a = answers.shift();
      if (a === undefined) throw new Error("fake Jolt: no answer scripted for this conflict");
      return apply(a, req);
    },
  };
}
