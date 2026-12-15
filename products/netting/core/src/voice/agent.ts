// SPDX-License-Identifier: AGPL-3.0-only
// V6 talk-through agent (VOICE.md workflow, talk modes, Answers, data model; TEST-CONTRACT "V6").
// A deterministic state machine walks the issues; AI `voice.turn` (NT09) only interprets loose answers and notes.
// Writes happen only after an explicit yes, through the NT06 store with If-Match; a confirmed answer stays a
// PendingWrite until the Answers write succeeds. No audio, network or process access here.
import { randomUUID } from "node:crypto";
import { headingOf, writeAnswers, type Answer, type IssueEntry } from "./issues";

export type TalkMode = "push_to_talk" | "call";
export const TALK_MODES: readonly TalkMode[] = ["push_to_talk", "call"];
export type Phase = "confirm_list" | "walking" | "done" | "stopped";

export interface TalkStore {
  read(): Promise<{ text: string; version: number }>;
  write(text: string, ifMatch: number): Promise<{ version: number }>;
}
export interface TalkAi { run(req: { action: "voice.turn"; input: unknown }): Promise<unknown> }
export interface PendingWrite { sessionId: string; issueId: string; field: "answer" | "notes"; text: string; confirmedAt: string; written: boolean }
export interface ToolCall { tool: string; args: Record<string, unknown> }
export interface TurnOutput { replies: string[]; toolCalls: ToolCall[]; delivery: "text" | "speech" }
export interface TalkState { phase: Phase; mode: TalkMode; currentIssueId: string | null; answered: string[]; deferred: string[] }

export interface TalkthroughOptions {
  issues: IssueEntry[];
  ai: TalkAi;
  clock: { now(): number };
  store: TalkStore;
  mode?: TalkMode;
  snapshot?: unknown;
}

interface Snapshot {
  v: 1; sessionId: string; phase: Phase; order: number[]; idx: number;
  answers: Array<[number, { answer: string; note?: string }]>; deferred: number[]; pending: PendingWrite[]; lastWritten: string | null;
}

const YES = new Set(["yes", "yeah", "yep", "correct", "that's right", "thats right", "that is right", "save it"]);
const NO = new Set(["no", "nope"]);
const SKIP = new Set(["skip", "skip this", "skip it", "next", "next one", "next issue"]);
const DEFER = new Set(["defer", "defer this", "defer it", "come back to this", "come back to it", "come back to this later"]);
const BACK = new Set(["go back", "back", "previous", "previous one", "previous issue"]);
const REPEAT = new Set(["repeat", "repeat that", "say that again", "read the options again", "read it again", "again"]);
const STOP = new Set(["stop", "end", "stop here", "that's enough", "end the session"]);

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!]+$/, "").trim();
const isMode = (m: unknown): m is TalkMode => typeof m === "string" && (TALK_MODES as readonly string[]).includes(m);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function createTalkthrough(opts: TalkthroughOptions) {
  const mode0 = opts.mode ?? "push_to_talk";
  if (!isMode(mode0)) throw new Error(`Unknown talk mode: ${String(mode0)}`);
  let mode: TalkMode = mode0;
  const issues: IssueEntry[] = (Array.isArray(opts.issues) ? opts.issues : []).map((i) => ({ ...i, options: [...(i.options ?? [])] }));
  const byN = new Map(issues.map((i) => [i.n, i]));
  const rank = new Map(issues.map((i, k) => [i.n, k]));
  const { ai, clock, store } = opts;

  let sessionId: string = randomUUID();
  let phase: Phase = "confirm_list";
  let order: number[] = issues.map((i) => i.n);
  let idx = 0;
  const answers = new Map<number, { answer: string; note?: string }>();
  const deferred = new Set<number>();
  let pendingWrites: PendingWrite[] = [];
  let lastWritten: string | null = null;
  let confirm: { value: string; note?: string } | null = null;
  let started = false;
  let resumed = false;

  const snap = opts.snapshot as Partial<Snapshot> | undefined;
  if (isObj(snap) && snap.v === 1) {
    if (typeof snap.sessionId === "string") sessionId = snap.sessionId;
    if (Array.isArray(snap.order)) order = snap.order.filter((n) => byN.has(n));
    if (typeof snap.idx === "number") idx = Math.max(0, Math.min(snap.idx, order.length));
    for (const [n, a] of snap.answers ?? []) if (byN.has(n) && isObj(a) && typeof a.answer === "string") answers.set(n, { answer: a.answer, ...(typeof a.note === "string" ? { note: a.note } : {}) });
    for (const n of snap.deferred ?? []) if (byN.has(n)) deferred.add(n);
    pendingWrites = (snap.pending ?? []).filter(isObj).map((p) => ({ ...p }));
    lastWritten = typeof snap.lastWritten === "string" ? snap.lastWritten : null;
    resumed = snap.phase !== "confirm_list";
  }

  const sorted = (ns: Iterable<number>) => [...ns].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  const current = () => (phase === "walking" && idx < order.length ? byN.get(order[idx]) : undefined);
  const delivery = () => (mode === "call" ? "speech" : "text") as TurnOutput["delivery"];

  function state(): TalkState {
    const c = current();
    return {
      phase, mode, currentIssueId: c ? String(c.n) : null,
      answered: sorted(answers.keys()).map(String),
      deferred: sorted([...deferred].filter((n) => !answers.has(n))).map(String),
    };
  }

  function issueText(i: IssueEntry) {
    const opts = i.options.length ? ` The options are: ${i.options.join("; ")}.` : "";
    return `${i.label}: ${i.question}${opts}`;
  }

  /** Answered issues; deferred ones only in the final write (done or stopped), see V6-build.md. */
  function desired(): Answer[] {
    const out: Answer[] = [];
    const final = phase === "done" || phase === "stopped";
    for (const n of sorted(new Set([...answers.keys(), ...(final ? deferred : [])]))) {
      const i = byN.get(n)!, a = answers.get(n);
      if (a) out.push({ n, label: i.label, answer: a.answer, ...(a.note ? { note: a.note } : {}) });
      else out.push({ n, label: i.label, status: "deferred" });
    }
    return out;
  }

  /** Lines of a trailing Answers section already in the file (an earlier session), kept unless we answer them now. */
  function existingAnswers(text: string): Answer[] {
    const lines = text.split(/\r?\n/);
    let at = -1;
    for (let k = 0; k < lines.length; k++) {
      const h = headingOf(lines[k]);
      if (h) at = /^answers\b/i.test(h.text.replace(/\*\*/g, "").trim()) ? k : -1;
    }
    if (at < 0) return [];
    const out: Answer[] = [];
    for (const l of lines.slice(at + 1)) {
      const m = /^(\d+)\. \*\*(.+?)\*\*: (.*)$/.exec(l);
      if (!m) continue;
      out.push(m[3] === "Deferred." ? { n: Number(m[1]), label: m[2], status: "deferred" } : { n: Number(m[1]), label: m[2], answer: m[3] });
    }
    return out;
  }

  type WriteResult = "ok" | "none" | "conflict" | "down";
  async function attemptWrite(force: boolean): Promise<WriteResult> {
    const want = desired();
    const key = JSON.stringify(want);
    const unwritten = pendingWrites.some((p) => !p.written);
    if (!unwritten && !(force && want.length && key !== lastWritten)) return "none";
    // Contract (ISSUES row 64): any store failure is retried once (2 attempts) in the same turn.
    // The last failure decides the result: 412 -> "conflict", anything else -> "down".
    let last: WriteResult = "down";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const cur = await store.read();
        const mine = new Set(want.map((a) => a.n));
        const all = [...existingAnswers(cur.text).filter((a) => !mine.has(a.n)), ...want];
        await store.write(writeAnswers(cur.text, all), cur.version);
        for (const p of pendingWrites) p.written = true;
        pendingWrites = [];
        lastWritten = key;
        return "ok";
      } catch (e) {
        last = isObj(e) && e.status === 412 ? "conflict" : "down"; // re-read and retry once
      }
    }
    return last;
  }

  function writeMessage(r: WriteResult): string[] {
    if (r === "down") return ["I couldn't save that right now; I'm keeping it and will try again."];
    if (r === "conflict") return ["The file was changed elsewhere, so I couldn't save yet; I'm keeping your answer and will try again."];
    return [];
  }

  function summary(prefix: string) {
    const names = (ns: number[]) => (ns.length ? ns.map((n) => byN.get(n)!.label).join(", ") : "none");
    const ans = sorted(answers.keys());
    const def = sorted([...deferred].filter((n) => !answers.has(n)));
    const open = order.filter((n) => !answers.has(n) && !deferred.has(n));
    return `${prefix} Answered: ${ans.length} (${names(ans)}). Deferred: ${def.length} (${names(def)}). Still open: ${open.length} (${names(open)}).`;
  }

  function out(replies: string[], toolCalls: ToolCall[]): TurnOutput { return { replies, toolCalls, delivery: delivery() }; }

  function read(replies: string[], tools: ToolCall[]) {
    const c = current();
    if (!c) return;
    replies.push(issueText(c));
    tools.push({ tool: "read_issue", args: { issueId: String(c.n) } });
  }

  /** Moves to the next issue not yet answered; past the end the walk is done. */
  function advance(replies: string[], tools: ToolCall[]) {
    let k = idx + 1;
    while (k < order.length && answers.has(order[k])) k++;
    idx = k;
    if (idx >= order.length) {
      phase = "done";
      replies.push(summary("That's all the issues."));
      tools.push({ tool: "summary", args: {} });
    } else read(replies, tools);
  }

  async function finish(replies: string[], tools: ToolCall[], force = false): Promise<TurnOutput> {
    const r = await attemptWrite(force || phase === "done" || phase === "stopped");
    replies.push(...writeMessage(r));
    return out(replies, tools);
  }

  async function start(): Promise<TurnOutput> {
    const replies: string[] = [], tools: ToolCall[] = [];
    try { await store.read(); } catch { /* the write path reads again */ }
    started = true;
    if (!order.length) {
      phase = "done";
      replies.push("I found no open issues in this file, so there is nothing to talk through.");
      return out(replies, tools);
    }
    if (resumed) {
      resumed = false;
      phase = "walking";
      confirm = null;
      idx = Math.min(idx, order.length);
      if (idx >= order.length || answers.has(order[idx])) { idx = idx - 1; advance(replies, tools); }
      else read(replies, tools);
      replies.unshift("Resuming where we left off.");
      return out(replies, tools);
    }
    phase = "confirm_list";
    replies.push(listPrompt());
    return out(replies, tools);
  }

  function listPrompt() {
    const n = order.length;
    return `I found ${n} issue${n === 1 ? "" : "s"}: ${order.map((k) => byN.get(k)!.label).join(", ")}. Shall we go?`;
  }

  async function interpret(i: IssueEntry, text: string): Promise<{ intent: "option" | "note" | "unclear"; value?: string }> {
    try {
      const raw = await ai.run({
        action: "voice.turn",
        input: { issue: { n: i.n, label: i.label, question: i.question, options: [...i.options] }, text, stage: confirm ? "confirm" : "answer" },
      });
      const r = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!isObj(r) || typeof r.value !== "string") return { intent: "unclear" };
      if (r.intent === "option") {
        const v = r.value.trim().toLowerCase();
        const hit = i.options.find((o) => o.trim().toLowerCase() === v);
        return hit ? { intent: "option", value: hit } : { intent: "unclear" };
      }
      if (r.intent === "note" && r.value.trim()) return { intent: "note", value: r.value.trim() };
      return { intent: "unclear" };
    } catch {
      return { intent: "unclear" };
    }
  }

  const askConfirm = (replies: string[]) => replies.push(`You chose ${confirm!.value}${confirm!.note ? ` (note: ${confirm!.note})` : ""}, save that?`);

  async function turn(textIn: string): Promise<TurnOutput> {
    const replies: string[] = [], tools: ToolCall[] = [];
    const raw = typeof textIn === "string" ? textIn : "";
    const t = norm(raw);
    if (!started && phase === "confirm_list") return start();

    if (phase === "stopped" || phase === "done") {
      if (phase === "done" && BACK.has(t) && order.length) {
        phase = "walking"; idx = order.length - 1; confirm = null;
        tools.push({ tool: "previous", args: {} });
        read(replies, tools);
        return finish(replies, tools);
      }
      replies.push("This talk-through is over.");
      return finish(replies, tools);
    }

    if (phase === "confirm_list") {
      const skipN = /^(?:skip|leave out|drop)(?: number| issue)? (\d+)$/.exec(t);
      if (YES.has(t) || t === "go" || t === "let's go") {
        phase = "walking"; idx = 0;
        read(replies, tools);
      } else if (skipN) {
        const n = Number(skipN[1]);
        if (order.includes(n)) { order = order.filter((k) => k !== n); replies.push(`OK, I'll leave out ${byN.get(n)!.label}.`); }
        else replies.push(`There is no issue number ${n}.`);
        if (!order.length) { phase = "done"; replies.push("That leaves nothing to talk through."); }
        else replies.push(listPrompt());
      } else if (STOP.has(t)) {
        phase = "stopped";
        replies.push(summary("Stopping here."));
        tools.push({ tool: "summary", args: {} }, { tool: "end_session", args: {} });
      } else if (NO.has(t)) {
        replies.push("OK, I won't start. Say yes when you want to go through them.");
      } else replies.push(listPrompt());
      return finish(replies, tools);
    }

    // walking
    const i = current()!;
    if (t === "") {
      if (confirm) askConfirm(replies); else read(replies, tools);
      return finish(replies, tools);
    }
    if (SKIP.has(t)) {
      confirm = null;
      tools.push({ tool: "next_open", args: { issueId: String(i.n) } });
      advance(replies, tools);
      return finish(replies, tools);
    }
    if (DEFER.has(t)) {
      confirm = null;
      deferred.add(i.n);
      tools.push({ tool: "defer", args: { issueId: String(i.n) } });
      replies.push(`Deferred ${i.label}.`);
      advance(replies, tools);
      return finish(replies, tools);
    }
    if (BACK.has(t)) {
      confirm = null;
      tools.push({ tool: "previous", args: {} });
      if (idx === 0) replies.push("This is the first issue.");
      else idx--;
      read(replies, tools);
      return finish(replies, tools);
    }
    if (REPEAT.has(t)) {
      read(replies, tools);
      if (confirm) askConfirm(replies);
      return finish(replies, tools);
    }
    if (STOP.has(t)) {
      confirm = null;
      phase = "stopped";
      replies.push(summary("Stopping here."));
      tools.push({ tool: "summary", args: {} }, { tool: "end_session", args: {} });
      return finish(replies, tools);
    }
    const isOption = !confirm && i.options.some((o) => norm(o) === t);
    if (YES.has(t) && !isOption) {
      if (!confirm) { replies.push("There's nothing to save yet."); read(replies, tools); return finish(replies, tools); }
      const c = confirm; confirm = null;
      answers.set(i.n, { answer: c.value, ...(c.note ? { note: c.note } : {}) });
      deferred.delete(i.n);
      pendingWrites.push({ sessionId, issueId: String(i.n), field: "answer", text: c.value, confirmedAt: new Date(clock.now()).toISOString(), written: false });
      tools.push({ tool: "set_answer", args: { issueId: String(i.n), text: c.value, ...(c.note ? { note: c.note } : {}) } });
      replies.push(`Got it: ${i.label}, ${c.value}.`);
      advance(replies, tools);
      return finish(replies, tools);
    }
    if (NO.has(t) && !isOption) {
      if (confirm) { confirm = null; replies.push("OK, not saved."); }
      read(replies, tools);
      return finish(replies, tools);
    }
    const noRest = /^(?:no|nope)[,;:]\s*(.+)$/.exec(raw.trim());
    const text = noRest ? noRest[1].trim() : raw.trim();
    if (noRest) confirm = null;
    const note = /^add a note:?\s*(.+)$/i.exec(text);
    if (note) {
      if (!confirm) { replies.push("Give an answer first, then the note."); read(replies, tools); return finish(replies, tools); }
      confirm.note = note[1].trim();
      tools.push({ tool: "add_note", args: { issueId: String(i.n), text: confirm.note } });
      askConfirm(replies);
      return finish(replies, tools);
    }
    const lower = norm(text);
    const exact = i.options.find((o) => norm(o) === lower);
    if (exact) {
      confirm = { value: exact };
      askConfirm(replies);
      return finish(replies, tools);
    }
    if (!i.options.length) {
      confirm = { value: text.replace(/[\r\n]+/g, " ") };
      askConfirm(replies);
      return finish(replies, tools);
    }
    const r = await interpret(i, text);
    if (r.intent === "option") { confirm = { value: r.value! }; askConfirm(replies); }
    else if (r.intent === "note" && confirm) {
      confirm.note = r.value;
      tools.push({ tool: "add_note", args: { issueId: String(i.n), text: r.value } });
      askConfirm(replies);
    } else {
      replies.push("Sorry, I didn't catch that.");
      if (confirm) askConfirm(replies); else read(replies, tools);
    }
    return finish(replies, tools);
  }

  async function setMode(m: TalkMode): Promise<TurnOutput> {
    if (!isMode(m)) throw new Error(`Unknown talk mode: ${String(m)}`);
    mode = m;
    return out([], []);
  }

  async function flush(): Promise<void> { await attemptWrite(false); }

  function snapshot(): Snapshot {
    return {
      v: 1, sessionId, phase, order: [...order], idx,
      answers: [...answers.entries()].map(([n, a]) => [n, { ...a }]),
      deferred: [...deferred], pending: pendingWrites.map((p) => ({ ...p })), lastWritten,
    };
  }

  return {
    start, turn, setMode, flush, snapshot, state,
    pending: (): PendingWrite[] => pendingWrites.map((p) => ({ ...p })),
    get started() { return started; },
  };
}
export type Talkthrough = ReturnType<typeof createTalkthrough>;
