// T5 (Lydia): src/frag/prompt.ts, pure.
//
// Contract (for Hrongar):
//   export const SHARED_RULES: string   // the prototype's RULES text, reworded per SPEC "Answer shape": says (each checked below, any case)
//                                       // "3 sentences", that assumptions are said apart from what is seen (words "seen" and "assum..."),
//                                       // "never invent" labels/values/text, and the reply is JSON with the keys "answer", "seen", "assumed".
//   export const NO_CHARACTER_VOICE = "no character voice"   // the line the Frag (standard) prompt carries
//   export interface HistoryLine { role: "grant" | "frag"; text: string }
//   export function buildPrompt(i: { pack: Pack; subject: Subject; context: string; question: string; history: readonly HistoryLine[] }): string
//
// Order of the result: SHARED_RULES (verbatim, at the very start) -> character layer -> subject.promptNotes (verbatim) -> context
//   -> history lines ("Grant: <text>" / "Frag: <text>", oldest first) (A) -> the question (trimmed) as the very last text.
// Character layer: for the pack with id "frag" it is only NO_CHARACTER_VOICE (no name, animal, motto or personality of any pack).
//   For any other pack it holds the pack's name, animal, motto and personality (those that exist) and NOT NO_CHARACTER_VOICE.
// An empty context is simply left out. Same input = same output.
import { describe, expect, it } from "vitest";
import type { Pack } from "./packs";
import { buildPrompt, NO_CHARACTER_VOICE, SHARED_RULES, type HistoryLine } from "./prompt";
import { getSubject } from "./subjects";

const frag: Pack = { id: "frag", name: "Frag", subjects: [], tools: [], enabled: true, scope: "shared", icon: "<svg/>" };
const thud: Pack = { id: "thud", name: "Thudmore", animal: "gorilla-bear", motto: "Smash it slowly.", personality: "Gruff, patient, fond of sums.", subjects: [], tools: [], enabled: true, scope: "shared", icon: "<svg/>" };
const general = getSubject("general");
const plc = getSubject("plc");
const base = { pack: frag, subject: general, context: "The viewing area shows Shot 2 · 10:23:03 AM.", question: "What is open?", history: [] as HistoryLine[] };
const at = (s: string, needle: string) => {
  const i = s.indexOf(needle);
  expect(i, `"${needle}" in the prompt`).toBeGreaterThanOrEqual(0);
  return i;
};

describe("shared rules", () => {
  it("say: 3 sentences or fewer, seen vs assumed, never invent, answer as JSON {answer, seen, assumed}", () => {
    expect(SHARED_RULES).toMatch(/3 sentences/i);
    expect(SHARED_RULES).toMatch(/never invent/i);
    expect(SHARED_RULES).toMatch(/assum/i);
    expect(SHARED_RULES).toMatch(/\bseen\b|\bsee\b|visible/i);
    expect(SHARED_RULES).toMatch(/JSON/);
    for (const k of ["answer", "seen", "assumed"]) expect(SHARED_RULES).toContain(`"${k}"`);
    expect(SHARED_RULES).not.toMatch(/Grant/); // the rules never name a person
  });
});

describe("buildPrompt: order", () => {
  it("shared rules, character, subject notes, context, history, question", () => {
    const p = buildPrompt({ ...base, pack: thud, subject: plc, history: [{ role: "grant", text: "earlier q" }, { role: "frag", text: "earlier a" }] });
    expect(p.startsWith(SHARED_RULES)).toBe(true);
    const order = [SHARED_RULES, "Thudmore", plc.promptNotes, base.context, "earlier q", "earlier a", "What is open?"].map((n) => at(p, n));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(p.trimEnd().endsWith("What is open?")).toBe(true);
  });

  it("the question is trimmed and last; an empty context is left out", () => {
    const p = buildPrompt({ ...base, context: "", question: "  Why?  " });
    expect(p.endsWith("Why?")).toBe(true);
    expect(p).not.toMatch(/undefined|null/);
  });

  it("is deterministic", () => {
    expect(buildPrompt(base)).toBe(buildPrompt({ ...base }));
  });

  it("each subject's notes reach the prompt", () => {
    for (const id of ["general", "cad", "plc", "windows", "documents"]) {
      const s = getSubject(id);
      expect(buildPrompt({ ...base, subject: s })).toContain(s.promptNotes);
    }
  });
});

describe("buildPrompt: the character layer", () => {
  it("Frag says no character voice and carries no name, animal, motto or personality of a character", () => {
    const p = buildPrompt(base);
    expect(p).toContain(NO_CHARACTER_VOICE);
    for (const t of [thud.name, thud.animal!, thud.motto!, thud.personality!]) expect(p).not.toContain(t);
  });

  it("even a Frag pack that has character fields set (a hand-edited pack.json) adds none of them", () => {
    const p = buildPrompt({ ...base, pack: { ...frag, motto: "Hand-edited motto", animal: "newt", personality: "Wry." } });
    expect(p).toContain(NO_CHARACTER_VOICE);
    for (const t of ["Hand-edited motto", "newt", "Wry."]) expect(p).not.toContain(t);
  });

  it("Thud's prompt holds the character layer (name, animal, motto, personality) and not the no-voice line", () => {
    const p = buildPrompt({ ...base, pack: thud });
    for (const t of [thud.name, thud.animal!, thud.motto!, thud.personality!]) expect(p).toContain(t);
    expect(p).not.toContain(NO_CHARACTER_VOICE);
    expect(p.startsWith(SHARED_RULES)).toBe(true); // the shared rules still lead
  });

  it("a character pack with only a name still works", () => {
    const p = buildPrompt({ ...base, pack: { ...thud, animal: undefined, motto: undefined, personality: undefined } });
    expect(p).toContain("Thudmore");
    expect(p).not.toMatch(/undefined/);
  });
});

describe("buildPrompt: history and switching packs (R10, R11)", () => {
  const history: HistoryLine[] = [
    { role: "grant", text: "What is the rung?" },
    { role: "frag", text: "Smash it slowly: it is an open contact." },
    { role: "grant", text: "And the coil?" },
    { role: "frag", text: "The coil is Motor_Run." },
  ];

  it("lists the history oldest first, labelled Grant and Frag", () => {
    const p = buildPrompt({ ...base, history });
    expect(p).toContain("Grant: What is the rung?");
    expect(p).toContain("Frag: The coil is Motor_Run.");
    expect(at(p, "What is the rung?")).toBeLessThan(at(p, "The coil is Motor_Run."));
  });

  it("switching the pack keeps every history line", () => {
    for (const pack of [frag, thud]) {
      const p = buildPrompt({ ...base, pack, history });
      for (const h of history) expect(p).toContain(h.text);
    }
  });

  it("R11: a history of Thud's answers, then the Frag pack: still no character voice, none of Thud's layer, history kept", () => {
    const asThud = buildPrompt({ ...base, pack: thud, history });
    expect(asThud).toContain(thud.personality!);
    const p = buildPrompt({ ...base, pack: frag, history: [...history, { role: "grant", text: "Now plain please." }] });
    expect(p).toContain(NO_CHARACTER_VOICE);
    for (const t of [thud.name, thud.animal!, thud.personality!]) expect(p).not.toContain(t);
    expect(p).toContain("Smash it slowly: it is an open contact."); // the old answer text stays as history
  });
});
