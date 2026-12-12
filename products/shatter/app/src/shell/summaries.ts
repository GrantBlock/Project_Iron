// T6: where the window's session summaries and the inbox's Unsorted list come from (the pattern of clips.ts).
//   - desktop app: window.shatter.summaries / .inbox / .claudeCode (main: the host's summaries, its summary-added
//     pushes, this PC's inbox);
//   - dev build only, with ?fake and no window.shatter: a test-only door (summariesFake.ts), loaded with a dynamic
//     import inside an import.meta.env.DEV branch, so a production build drops it;
//   - any other browser: no host, so nothing is listed and Save summary explains why.
import type { NewSummary, ShatterBridge, Summary, UnsortedRow } from "../native/bridge";
import { SummarySchema, oldestFirst } from "../native/summary";

export interface SummariesBackend {
  readonly kind: "desktop" | "fake" | "none";
  list(sessionId: string): Promise<Summary[]>;
  body(sessionId: string, summaryId: string): Promise<string>;
  add(sessionId: string, summary: NewSummary): Promise<Summary>;
  onAdded(listener: (s: Summary) => void): () => void;
  unsorted(): Promise<UnsortedRow[]>;
  onUnsorted(listener: (rows: UnsortedRow[]) => void): () => void;
  /** The Claude Code project folders found on this PC (the Settings field's auto-fill). */
  claudeCodeFolders(): Promise<string[]>;
  close(): void;
}

const none: SummariesBackend = {
  kind: "none",
  list: async () => [],
  body: () => Promise.reject(new Error("Summaries are kept on the Shatter host: open them in the Shatter desktop app.")),
  add: () => Promise.reject(new Error("Summaries are saved on the Shatter host: use the Shatter desktop app.")),
  onAdded: () => () => undefined,
  unsorted: async () => [],
  onUnsorted: () => () => undefined,
  claudeCodeFolders: async () => [],
  close: () => undefined,
};

export function desktopSummaries(b: ShatterBridge): SummariesBackend {
  return {
    kind: "desktop",
    list: (id) => b.summaries.list(id),
    body: (id, sid) => b.summaries.body(id, sid),
    add: (id, s) => b.summaries.add(id, s),
    onAdded: (l) => b.summaries.onAdded(l),
    unsorted: () => b.inbox?.unsorted() ?? Promise.resolve([]),
    onUnsorted: (l) => b.inbox?.onUnsorted(l) ?? (() => undefined),
    claudeCodeFolders: () => b.claudeCode?.folders() ?? Promise.resolve([]),
    close: () => undefined,
  };
}

export async function loadSummariesBackend(search: string, bridge: ShatterBridge | undefined): Promise<SummariesBackend> {
  if (bridge?.summaries) return desktopSummaries(bridge);
  if (import.meta.env.DEV) {
    if (!bridge && new URLSearchParams(search).has("fake")) {
      const { createFakeSummaries } = await import("./summariesFake");
      return createFakeSummaries(window);
    }
  }
  return none;
}

/** Add summaries to a list (by id; zod-checked), oldest first. */
export function mergeSummaries(list: readonly Summary[], more: readonly unknown[]): Summary[] {
  const out = [...list];
  for (const m of more) {
    const r = SummarySchema.safeParse(m);
    if (r.success && !out.some((s) => s.id === r.data.id)) out.push(r.data);
  }
  return out.sort(oldestFirst);
}

/** The session's summaries, oldest first. */
export const sessionSummaries = (all: readonly Summary[], sessionId: string | null): Summary[] => (sessionId ? all.filter((s) => s.sessionId === sessionId).sort(oldestFirst) : []);

/** The captured reply: the newest Markdown copy from Claude (the app or Claude Code) among this PC's Copies. */
export function capturedReply<T extends { type: string; origin: string; text: string | null; createdAt: string; flagged: boolean }>(copies: readonly T[]): T | null {
  let best: T | null = null;
  for (const c of copies) {
    if (c.type !== "markdown" || (c.origin !== "claude-app" && c.origin !== "claude-code") || c.flagged || !c.text?.trim()) continue;
    if (!best || Date.parse(c.createdAt) > Date.parse(best.createdAt)) best = c;
  }
  return best;
}
