// SPDX-License-Identifier: AGPL-3.0-only
// T10: other parts of the shell ask the right sidebar to expand a section (Distill › Outline, an AI action opens AI notes).
export type SectionId = "outline" | "backlinks" | "tags-properties" | "ai-notes";

const listeners = new Set<(id: SectionId) => void>();

/** The right panel listens here; returns the unsubscribe. */
export function onExpandSection(fn: (id: SectionId) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
export function expandSection(id: SectionId): void {
  for (const fn of listeners) fn(id);
}
