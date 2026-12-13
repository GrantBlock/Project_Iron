// SPDX-License-Identifier: AGPL-3.0-only
// T6: what a masked or blocked clip's stub row says (SPEC screen 3, J7; test/T6-CONTRACT.md section 5). Fails closed: any
// status but "clean" is a stub, and a reason it does not know reads plain "Blocked". The rule id is never part of the text.
import type { Clip } from "../contract";

const REASONS: Readonly<Record<string, string>> = {
  "secret-pattern": "Blocked: looks like a key",
  "os-private": "Blocked: private",
  "app-denylist": "Blocked: private app",
  "size-limit": "Blocked: too large",
};

/** True for every clip that is not clean (masked, blocked, or a status Jolt does not know). */
export function isStub(clip: Pick<Clip, "filter">): boolean {
  return clip.filter?.status !== "clean";
}

/** The stub's text, or null for a clean clip. */
export function stubText(filter: Clip["filter"]): string | null {
  if (filter?.status === "clean") return null;
  if (filter?.status !== "masked" && filter?.status !== "blocked") return "Blocked";
  const reason = filter.reason;
  return (reason !== undefined && Object.prototype.hasOwnProperty.call(REASONS, reason) ? REASONS[reason] : undefined) ?? "Blocked";
}
