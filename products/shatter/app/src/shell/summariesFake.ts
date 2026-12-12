// T6, test only: the browser e2e's door for summaries (e2e/t6-claude-code.spec.ts). Loaded only by summaries.ts in a
// dev build with ?fake and no window.shatter; never in a production or Electron build.
//   window.__shatterFake.summaryAdded(summary, body)   a summary exactly as the host's summary-added event delivers it
//   window.__shatterFake.inboxUnsorted(items)          the inbox router's Unsorted list
// Save summary acts on a simulated host: `<local date>-<n>` per session, refused when the safety filter flags it.
import type { Summary, UnsortedRow } from "../native/bridge";
import { classify } from "../native/safety";
import { NewSummarySchema, SummarySchema, localDate } from "../native/summary";
import type { SummariesBackend } from "./summaries";

type FakeDoor = { summaryAdded(s: Summary, body: string): void; inboxUnsorted(items: UnsortedRow[]): void };

/** The open instances' doors, newest last: React's dev double effect can close an older load after a newer one. */
const open: FakeDoor[] = [];

export function createFakeSummaries(win: Window): SummariesBackend {
  const added = new Set<(s: Summary) => void>();
  const unsortedListeners = new Set<(rows: UnsortedRow[]) => void>();
  const stored = new Map<string, { summary: Summary; body: string }>();
  let unsorted: UnsortedRow[] = [];
  let seq = 0;
  const emit = (s: Summary) => added.forEach((l) => l(s));

  const door: FakeDoor = {
    summaryAdded(s, body) {
      const summary = SummarySchema.parse(s);
      stored.set(summary.id, { summary, body: String(body) });
      emit(summary);
    },
    inboxUnsorted(items) {
      unsorted = items.map((i) => ({ name: String(i.name), kind: i.kind === "clip" ? "clip" : "summary", session: i.session ?? null }));
      unsortedListeners.forEach((l) => l(unsorted));
    },
  };
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };
  const install = (d: FakeDoor) => void (w.__shatterFake = { ...(w.__shatterFake ?? {}), ...d });
  open.push(door);
  install(door);

  return {
    kind: "fake",
    async list(sessionId) {
      return [...stored.values()].map((v) => v.summary).filter((s) => s.sessionId === sessionId);
    },
    async body(_sessionId, summaryId) {
      const v = stored.get(summaryId);
      if (!v) throw new Error("That summary is not on the Shatter host any more.");
      return v.body;
    },
    async add(sessionId, input) {
      const r = NewSummarySchema.safeParse(input);
      if (!r.success) throw new Error("The summary is empty.");
      const verdict = classify(r.data.body);
      if (verdict.flagged) throw new Error(`The summary looks like it holds a secret (${verdict.reasons.join(", ")}), so Shatter did not save it.`);
      const day = localDate();
      const taken = new Set([...stored.values()].filter((v) => v.summary.sessionId === sessionId).map((v) => v.summary.name));
      let n = 1;
      while (taken.has(`${day}-${n}`)) n += 1;
      const now = new Date().toISOString();
      const summary: Summary = { id: `fake-sum-${++seq}`, sessionId, name: `${day}-${n}`, source: r.data.source, requestedAt: r.data.requestedAt ?? now, savedAt: now, savedTo: `summaries/${day}-${n}.md`, size: new TextEncoder().encode(r.data.body).length };
      stored.set(summary.id, { summary, body: r.data.body });
      emit(summary);
      return summary;
    },
    onAdded(l) {
      w.__shatterFake = { ...(w.__shatterFake ?? {}), ...door };
      added.add(l);
      return () => added.delete(l);
    },
    async unsorted() {
      return unsorted;
    },
    onUnsorted(l) {
      unsortedListeners.add(l);
      return () => unsortedListeners.delete(l);
    },
    claudeCodeFolders: async () => [],
    close() {
      added.clear();
      unsortedListeners.clear();
      const i = open.indexOf(door);
      if (i >= 0) open.splice(i, 1);
      if (w.__shatterFake?.summaryAdded !== door.summaryAdded) return;
      if (open.length) return install(open[open.length - 1]);
      const rest = Object.fromEntries(Object.entries(w.__shatterFake).filter(([k]) => !(k in door)));
      if (Object.keys(rest).length) w.__shatterFake = rest;
      else delete w.__shatterFake;
    },
  };
}
