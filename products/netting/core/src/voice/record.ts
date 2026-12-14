// SPDX-License-Identifier: AGPL-3.0-only
// V7: the Frag record of a talk-through (VOICE.md "Frag record", README ".jolt file format", TEST-CONTRACT "V7").
// On end core packs one `.jolt` (ownerApp frag) into the user's Shared store and keeps one NT08 `voice` record.
// The audio comes from the speech adapter over loopback and goes only into `assets/` of that `.jolt`.
import { randomUUID } from "node:crypto";
import { zip } from "./zip";
import type { IssueEntry } from "./issues";

/** What one talk-through keeps across calls (a resumed call shares it with the dropped one). */
export interface Chain {
  manifestId: string;
  fragId?: string;
  joltPath?: string;
  createdMs?: number;
  version: number;
  transcript: string[];
  audio: Buffer[];
  confirmedAt: Map<number, string>;
}
export const newChain = (): Chain => ({ manifestId: randomUUID(), version: 0, transcript: [], audio: [], confirmedAt: new Map() });

export interface AgentView { answers: Array<[number, { answer: string; note?: string }]>; deferred: number[] }

export interface RecordFiles { writeByPath(c: { userId: string; deviceId: string }, path: string, data: Buffer, sourceApp: string): { id: string; version: number } }
export interface RecordStore {
  newId(): string;
  create(c: { userId: string; deviceId: string }, id: string, body: Record<string, unknown>): { id: string; version: number };
  update(userId: string, id: string, body: Record<string, unknown>): { version: number };
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const baseName = (path: string) => { const n = path.slice(path.lastIndexOf("/") + 1); const d = n.lastIndexOf("."); return d > 0 ? n.slice(0, d) : n; };

export function issueList(issues: IssueEntry[], v: AgentView) {
  const ans = new Map(v.answers), def = new Set(v.deferred);
  return issues.map((i) => {
    const a = ans.get(i.n);
    const status = a ? "answered" : def.has(i.n) ? "deferred" : "open";
    return { n: i.n, label: i.label, question: i.question, options: [...(i.options ?? [])], status, ...(a ? { answer: a.answer, ...(a.note ? { notes: a.note } : {}) } : {}) };
  });
}

export function fallbackSummary(list: ReturnType<typeof issueList>) {
  const names = (st: string) => { const l = list.filter((i) => i.status === st).map((i) => i.label); return `${l.length}${l.length ? ` (${l.join(", ")})` : ""}`; };
  return `# Talk-through summary\n\nAnswered: ${names("answered")}.\nDeferred: ${names("deferred")}.\nStill open: ${names("open")}.\n`;
}

/** Writes (or rewrites) the `.jolt` and the record for the chain; returns the Frag session id. */
export async function writeRecord(o: {
  who: { userId: string; deviceId: string }; issuesPath: string; issues: IssueEntry[]; view: AgentView; chain: Chain;
  now: number; files: RecordFiles; records: RecordStore; summarize: (input: { transcript: string; issues: unknown }) => Promise<string>;
}): Promise<string> {
  const { chain, now } = o;
  chain.version += 1;
  chain.createdMs ??= now;
  chain.joltPath ??= `Voice/${day(now)} ${baseName(o.issuesPath)}.jolt`;
  const fragId = chain.fragId ?? o.records.newId();
  const list = issueList(o.issues, o.view);
  const decisions = list.filter((i) => i.status === "answered")
    .map((i) => ({ issueId: String(i.n), answer: i.answer!, confirmedAt: chain.confirmedAt.get(i.n) ?? new Date(now).toISOString() }));
  const transcript = `# Transcript\n\n${chain.transcript.join("\n\n")}\n`;
  let summary: string;
  try {
    summary = (await o.summarize({ transcript, issues: list })).trim();
    if (!summary) throw new Error("empty summary");
    summary += "\n";
  } catch { summary = fallbackSummary(list); }
  const title = `Talk-through: ${o.issuesPath.slice(o.issuesPath.lastIndexOf("/") + 1)}`;
  const audio = chain.audio.map((data, k) => ({ name: k === 0 ? "assets/audio.opus" : `assets/audio-${k + 1}.opus`, data }));
  const content = [
    { name: "content/transcript.md", data: Buffer.from(transcript, "utf8"), mime: "text/markdown" },
    { name: "content/summary.md", data: Buffer.from(summary, "utf8"), mime: "text/markdown" },
    { name: "content/issues.json", data: Buffer.from(JSON.stringify(list, null, 2), "utf8"), mime: "application/json" },
    { name: "content/decisions.json", data: Buffer.from(JSON.stringify(decisions, null, 2), "utf8"), mime: "application/json" },
    ...audio.map((a) => ({ ...a, mime: "audio/ogg" })),
  ];
  const manifest = {
    formatVersion: 1, id: chain.manifestId, ownerApp: "frag", title, sourceDevice: o.who.deviceId, sessionRef: fragId,
    created: new Date(chain.createdMs).toISOString(), modified: new Date(now).toISOString(), version: chain.version,
    primary: "content/summary.md", issuesPath: o.issuesPath,
    items: content.map((c) => ({ path: c.name, mime: c.mime, size: c.data.length })),
  };
  const bytes = zip([{ name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2), "utf8") }, ...content], now);
  const item = o.files.writeByPath(o.who, chain.joltPath, bytes, "frag");
  const body = {
    title, joltItemId: item.id, joltPath: chain.joltPath, issuesPath: o.issuesPath,
    answered: list.filter((i) => i.status === "answered").map((i) => String(i.n)),
    deferred: list.filter((i) => i.status === "deferred").map((i) => String(i.n)),
    endedAt: new Date(now).toISOString(),
  };
  if (chain.fragId) o.records.update(o.who.userId, fragId, body);
  else { o.records.create(o.who, fragId, body); chain.fragId = fragId; }
  return fragId;
}
