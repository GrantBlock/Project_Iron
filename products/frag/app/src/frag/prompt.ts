// T5: the prompt builder (SPEC "Packs", "Answer shape"). Order: shared rules -> character layer (Frag: no character voice)
// -> subject notes -> context (what the viewing area shows) -> the conversation so far -> the question, last. Pure.
import type { Pack } from "./packs";
import type { Subject } from "./subjects";

/** The prototype's RULES (design/prototype/index.html), reworded for the JSON answer (SPEC "Answer shape"). Never names a person. */
export const SHARED_RULES = [
  "You are Frag, an assistant inside a desktop app. The user asks about the image shown in the app's viewing area: either a shot of their whole screen (taken with Frag hidden) or a photo they added for context.",
  "Rules: answer in 3 sentences or fewer unless asked for more. Describe only what is visible; never invent labels, values or text you cannot see. Keep what you have seen apart from what you assume: anything you assume goes in \"assumed\", never in \"seen\". If the image doesn't show enough, say what is missing. You cannot click or type for the user; give them the steps.",
  'Reply with only a JSON object and no other text: {"answer": "<the answer in plain words>", "seen": ["<each thing you saw that the answer rests on>"], "assumed": ["<each thing you assumed>"]}.',
].join("\n");

/** The Frag (standard) pack's layer carries this line, and nothing of any character. */
export const NO_CHARACTER_VOICE = "no character voice";
const FRAG_LAYER = `Voice: plain and neutral. No jokes, no motto, ${NO_CHARACTER_VOICE}.`;

export interface HistoryLine {
  role: "grant" | "frag";
  text: string;
}

export interface PromptInput {
  pack: Pack;
  subject: Subject;
  /** What the viewing area shows ("" = left out). */
  context: string;
  question: string;
  /** Earlier messages of this chat, oldest first. */
  history: readonly HistoryLine[];
}

/** The character layer: for Frag only the no-voice line; for a character its name, animal, motto and personality. */
export function characterLayer(pack: Pack): string {
  if (pack.id === "frag") return FRAG_LAYER;
  const lines = [`Character: in this chat you speak as ${pack.name}${pack.animal ? `, the ${pack.animal}` : ""}. The rules above still come first; the voice never changes the facts.`];
  if (pack.motto) lines.push(`Motto: ${pack.motto}`);
  if (pack.personality) lines.push(`Personality: ${pack.personality}`);
  return lines.join("\n");
}

const LABEL = { grant: "Grant", frag: "Frag" } as const;

export function buildPrompt(i: PromptInput): string {
  const parts = [SHARED_RULES, characterLayer(i.pack), i.subject.promptNotes];
  const context = i.context.trim();
  if (context) parts.push(`What the viewing area shows: ${context}`);
  if (i.history.length) parts.push(["The conversation so far, oldest first:", ...i.history.map((h) => `${LABEL[h.role]}: ${h.text}`)].join("\n"));
  parts.push(`Question:\n${i.question.trim()}`);
  return parts.join("\n\n");
}
