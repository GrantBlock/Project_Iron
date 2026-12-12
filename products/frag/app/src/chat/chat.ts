// The Frag chat (Run 1 start): the messages of one thread and the engine seam. Pure, so it is unit-tested without React.
// The engine is a stand-in until Grant picks one (START.md D1, recommended: Claude Code CLI on the PC that asks); the
// capture of the viewing area and the subject picker come later (START.md T3, T6).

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
}

/** What the viewing area shows: Frag sees it with every question (Grant 2026-12-11). */
export interface Attachment {
  /** The image as a data: URL. */
  dataUrl: string;
  /** "Shot 2 · 10:23:03 AM" or "Photo · name.png". */
  name: string;
  kind: "shot" | "photo";
  /** Where a shot was saved on this PC (Local). */
  path?: string;
}

/** Answers one question. Throws with a plain-language message when it cannot. */
export type Engine = (question: string, history: readonly Message[], attachment?: Attachment) => Promise<string>;

export const NO_ENGINE = "No engine connected yet. Frag will answer here once the engine is chosen (START.md D1).";

/** The stand-in engine: says that no engine is connected. */
export const placeholderEngine: Engine = async () => {
  throw new Error(NO_ENGINE);
};

let seq = 0;
const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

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
