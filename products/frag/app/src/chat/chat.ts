// The Frag chat: the messages of one thread and the engine seam. Pure, so it is unit-tested without React.
// T6: answers carry Seen / Assumed lists, the character and the subject; messages keep the shot's capture path.

export type Role = "grant" | "frag";

export interface Message {
  id: string;
  role: Role;
  text: string;
  /** ms since epoch, stamped when the message is added. */
  at: number;
  /** True while Frag is still answering. */
  pending?: boolean;
  /** True when the engine could not answer; text says why. */
  error?: boolean;
  /** What Frag saw with this question (data: URL, shown as a thumbnail). */
  image?: string;
  /** Its name ("Shot 2 · 10:23:03 AM"). */
  imageName?: string;
  /** A plain note under the question (T4: a photo that was not sent to the engine). */
  note?: string;
  /** T6: the shot's capture path (the thumbnail's file); `image` stays the data: URL for display. */
  imagePath?: string;
  /** T6: what Frag saw in the image, and what it assumed (the engine's lists). */
  seen?: string[];
  assumed?: string[];
  /** T6: the pack that wrote the answer, and the subject the question was asked under. */
  characterId?: string;
  subjectId?: string;
}

/** What the viewing area shows: Frag sees it with every question (Grant 2026-12-11). */
export interface Attachment {
  /** The image as a data: URL. */
  dataUrl: string;
  /** "Shot 2 · 10:23:03 AM", "Photo · name.png", "File · name.pdf" or "Page · example.com". */
  name: string;
  /** T7: "file" (Open file) and "page" (Open web page) too. */
  kind: "shot" | "photo" | "file" | "page";
  /** Where a shot, or the capture of a file or page (T7), was saved on this PC (Local/captures). */
  path?: string;
}

/** T6: the structured answer (engine.ts `Answer`). */
export interface EngineAnswer {
  answer: string;
  seen: string[];
  assumed: string[];
}

/** T6: what the question was asked as. */
export interface AskOptions {
  subjectId: string;
  characterId: string;
}

/** Answers one question: a plain string (no lists) or the structured answer. Throws with a plain-language message when it cannot. */
export type Engine = (question: string, history: readonly Message[], attachment?: Attachment, options?: AskOptions) => Promise<string | EngineAnswer>;

/** A plain string or a structured answer as one shape. */
export function readAnswer(r: string | EngineAnswer): EngineAnswer {
  if (typeof r === "string") return { answer: r, seen: [], assumed: [] };
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { answer: typeof r?.answer === "string" ? r.answer : "", seen: list(r?.seen), assumed: list(r?.assumed) };
}

export const NO_ENGINE = "No engine connected yet. Frag will answer here once the engine is chosen (START.md D1).";

/** The stand-in engine: says that no engine is connected. */
export const placeholderEngine: Engine = async () => {
  throw new Error(NO_ENGINE);
};

let seq = 0;
/** A message id: time, a counter and a random part, so messages from two PCs in one Shared thread never share an id
 *  (review round 1, item 1). */
const rand = () => Math.random().toString(36).slice(2, 8).padEnd(6, "0");
const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}${rand()}`;

export function addMessage(list: readonly Message[], role: Role, text: string, extra: Partial<Message> = {}): Message[] {
  return [...list, { id: newId(), role, text, at: Date.now(), ...extra }];
}

/** Replace one message (by id) with new fields. */
export function settle(list: readonly Message[], id: string, patch: Partial<Message>): Message[] {
  return list.map((m) => (m.id === id ? { ...m, ...patch } : m));
}

/** A question worth sending: trimmed, not empty. */
export function cleanQuestion(text: string): string | null {
  const t = text.trim();
  return t ? t : null;
}
