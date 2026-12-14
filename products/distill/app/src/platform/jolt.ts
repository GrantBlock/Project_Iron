// SPDX-License-Identifier: AGPL-3.0-only
// T8 (ISSUES 8): the in-app stand-in for Jolt's conflict window. The desktop platform asks it when the bridge has no
// `jolt` member; the shell registers the window (src/sync/ConflictWindow.tsx) here. The real Jolt call replaces it later.
import type { ConflictRequest, ConflictResolution } from "../sync/types";

type Ask = (req: ConflictRequest) => Promise<ConflictResolution | null>;
let ask: Ask | null = null;

/** The shell's window; returns the unregister. */
export function setInAppConflictWindow(fn: Ask): () => void {
  ask = fn;
  return () => {
    if (ask === fn) ask = null;
  };
}

export function askInAppWindow(req: ConflictRequest): Promise<ConflictResolution | null> {
  if (!ask) return Promise.reject(new Error("The conflict window is not available in this window"));
  return ask(req);
}
