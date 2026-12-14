// SPDX-License-Identifier: AGPL-3.0-only
// V6 helpers: fakes for the talk-through agent (store, AI, clock) and a scripted-session driver. Invented data only.
// See TEST-CONTRACT.md "V6".
import { expect } from "vitest";
import { writeAnswers, type IssueEntry } from "../../../src/voice/issues";
import { createTalkthrough } from "../../../src/voice/agent";

export type Mode = "push_to_talk" | "call";
export const MODES: Mode[] = ["push_to_talk", "call"];

export const FILE = "# Garden build\n\nOpen questions from the planning call.\n\n1. Q1: Which fence height?\n2. Q2: Is the north gate wide enough?\n3. Q3: Which roof material?\n4. Q4: What colour for the shed?\n";

export function issue(n: number, label: string, question: string, options: string[] = []): IssueEntry {
  return { n, label, question, options, sourceExcerpt: "", status: "open", sourceLines: { start: 4 + n, end: 4 + n } } as IssueEntry;
}
export const ISSUES = (): IssueEntry[] => [
  issue(1, "Q1", "Which fence height?", ["1.8 m", "2.4 m"]),
  issue(2, "Q2", "Is the north gate wide enough?", ["Yes", "No"]),
  issue(3, "Q3", "Which roof material?", ["Slate", "Tin", "Cedar"]),
  issue(4, "Q4", "What colour for the shed?"),
];

export const T0 = Date.parse("2026-12-14T10:00:00.000Z");
export const fakeClock = () => { let t = T0; return { now: () => t, advance: (ms: number) => { t += ms; } }; };

/** The V6 store (A): the NT06 file as one text plus a version. A stale `ifMatch` rejects with `{ status: 412 }`; any other failure is any other rejection. */
export class FakeStore {
  text: string; version = 1;
  reads = 0;
  writes: Array<{ text: string; ifMatch: number }> = [];
  /** Reject the next N writes with a plain error (store down). */
  failNext = 0;
  /** Reject the next N writes with 412 although the version matches (an edit raced in); the file changes underneath. */
  conflictNext = 0;
  constructor(text = FILE) { this.text = text; }
  async read() { this.reads++; return { text: this.text, version: this.version }; }
  async write(text: string, ifMatch: number) {
    if (this.failNext > 0) { this.failNext--; throw new Error("store down"); }
    if (this.conflictNext > 0) { this.conflictNext--; this.external("\nEdited on a PC.\n"); }
    if (ifMatch !== this.version) throw Object.assign(new Error("precondition failed"), { status: 412 });
    this.writes.push({ text, ifMatch });
    this.text = text; this.version++;
    return { version: this.version };
  }
  /** Someone else edits the file (a PC): version moves on. */
  external(append: string) { this.text += append; this.version++; }
}

/** The `ai` the agent gets (V5's `{ run(req): Promise<unknown> }` shape). Action `voice.turn` only; replies are queued JSON or a function. */
export class FakeTurnAi {
  calls: any[] = [];
  reply: unknown | ((req: any) => unknown) = { intent: "unclear" };
  async run(req: any) {
    this.calls.push(req);
    const r = typeof this.reply === "function" ? (this.reply as any)(req) : this.reply;
    return typeof r === "string" ? r : JSON.stringify(r);
  }
}

export interface Rig {
  tt: ReturnType<typeof createTalkthrough>;
  store: FakeStore; ai: FakeTurnAi; clock: ReturnType<typeof fakeClock>;
  /** Send one user turn, return all reply text joined (and keep the whole output in `last`). */
  say(text: string): Promise<string>;
  last: any;
  /** Every reply line the agent has produced so far. */
  said: string[];
}
export function rig(o: { mode?: Mode; issues?: IssueEntry[]; store?: FakeStore; snapshot?: unknown } = {}): Rig {
  const store = o.store ?? new FakeStore(), ai = new FakeTurnAi(), clock = fakeClock();
  const tt = createTalkthrough({ issues: o.issues ?? ISSUES(), ai, clock, store, mode: o.mode ?? "push_to_talk", ...(o.snapshot ? { snapshot: o.snapshot } : {}) } as any);
  const r: Rig = {
    tt, store, ai, clock, last: undefined, said: [],
    async say(text) { const out = await tt.turn(text); r.last = out; r.said.push(...out.replies); return out.replies.join("\n"); },
  };
  return r;
}
export async function begin(r: Rig): Promise<string> {
  const out = await r.tt.start(); r.last = out; r.said.push(...out.replies); return out.replies.join("\n");
}
/** start + "yes" to the list: now reading issue 1. */
export async function walkFrom(r: Rig) { await begin(r); return r.say("yes"); }

/** The Answers section the file must hold, built with V5's own writer (original text is the prefix). */
export const expectedFile = (answers: Parameters<typeof writeAnswers>[1], original = FILE) => writeAnswers(original, answers);
export const answersOf = (text: string) => text.slice(text.indexOf("## Answers"));
export const count = (hay: string, needle: string) => hay.split(needle).length - 1;
export function expectSaved(store: FakeStore, label: string, answer: string) {
  expect(store.text).toMatch(new RegExp(`\\*\\*${label}\\*\\*: ${answer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
}
