// SPDX-License-Identifier: AGPL-3.0-only
// T7 (Lydia, test support): a seeded generator of an invented 5,000-note library for the timing tests (SPEC success criterion 3).
// Pure and deterministic: the same `seed` gives the same notes byte for byte. No real words beyond the lorem and engineering lists
// below, no names, no hosts. Contract: test/T7-CONTRACT.md "The 5,000-note fixture". Node side only (the browser tests ship the
// notes to the page as JSON).
export interface GenNote {
  /** Library-relative, `/`. Unique. `Area 07/Valve bracket 0042.md`, some one folder deeper. */
  path: string;
  text: string;
}
export interface Gen {
  notes: GenNote[];
  /** An invented word that is in the TITLE (and so the first heading and the file name) of exactly `titleNeedleCount` notes and nowhere else. */
  titleNeedle: string;
  titleNeedleCount: number;
  /** An invented word that is in the BODY of exactly `bodyNeedleCount` notes and nowhere else. */
  bodyNeedle: string;
  bodyNeedleCount: number;
  /** A word that is in the body of very many notes (an engineering word). */
  commonWord: string;
}

const LOREM = ["lorem", "ipsum", "dolor", "sit", "amet", "consectetur", "adipiscing", "elit", "sed", "eiusmod", "tempor", "incididunt", "labore", "dolore", "magna", "aliqua", "enim", "minim", "veniam", "nostrud", "ullamco", "laboris", "nisi", "aliquip", "commodo", "consequat", "duis", "aute", "irure", "reprehenderit", "voluptate", "velit", "esse", "cillum", "fugiat", "nulla", "pariatur", "excepteur", "sint", "occaecat"];
const ENGINEERING = ["pump", "skid", "conveyor", "retrofit", "drive", "motor", "guide", "rail", "bracket", "sensor", "valve", "gasket", "torque", "bearing", "coupling", "shaft", "panel", "wiring", "relay", "fuse", "gauge", "flange", "hose", "weld", "fixture", "jig", "clamp", "spindle", "gearbox", "encoder"];
const TAGS = ["plant", "line-1", "line-2", "line-3", "shop", "audit", "spares", "vendor", "safety", "plant/line-1", "plant/line-2", "plant/line-3"];

export const TITLE_NEEDLE = "vexillum";
export const BODY_NEEDLE = "quibbleframe";
export const COMMON_WORD = "pump";

/** mulberry32: a small seeded generator. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function gen5000(opts: { count?: number; seed?: number } = {}): Gen {
  const count = opts.count ?? 5000;
  const rand = rng(opts.seed ?? 7);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const sentence = (): string => {
    const n = 8 + Math.floor(rand() * 7);
    const words: string[] = [];
    for (let i = 0; i < n; i++) words.push(rand() < 0.35 ? pick(ENGINEERING) : pick(LOREM));
    return cap(words.join(" ")) + ".";
  };
  const notes: GenNote[] = [];
  let titleNeedleCount = 0;
  let bodyNeedleCount = 0;
  for (let i = 0; i < count; i++) {
    const area = `Area ${String((i % 20) + 1).padStart(2, "0")}`;
    const folder = i % 7 === 3 ? `${area}/Sub ${(i % 3) + 1}` : area;
    const num = String(i).padStart(4, "0");
    const titleNeedle = i % 250 === 0;
    const bodyNeedle = i % 125 === 5;
    const title = `${titleNeedle ? cap(TITLE_NEEDLE) : cap(pick(ENGINEERING))} ${pick(ENGINEERING)} ${num}`;
    if (titleNeedle) titleNeedleCount++;
    if (bodyNeedle) bodyNeedleCount++;
    const month = String((i % 12) + 1).padStart(2, "0");
    const day = String((i % 27) + 1).padStart(2, "0");
    const fm: string[] = ["---"];
    if (i % 3 === 0) fm.push(`tags: [${pick(TAGS)}, ${pick(TAGS)}]`);
    fm.push(`created: 2026-01-01T09:00:00.000Z`, `updated: 2026-${month}-${day}T09:00:00.000Z`, "---");
    const body: string[] = [`# ${title}`, ""];
    const paragraphs = 3 + Math.floor(rand() * 4);
    for (let p = 0; p < paragraphs; p++) body.push(sentence() + " " + sentence(), "");
    if (bodyNeedle) body.push(`Tagged with ${BODY_NEEDLE} for the audit.`, "");
    if (i % 11 === 0) body.push(`Follow-up #${pick(TAGS)}`, "");
    notes.push({ path: `${folder}/${title}.md`, text: fm.join("\n") + "\n" + body.join("\n") });
  }
  return { notes, titleNeedle: TITLE_NEEDLE, titleNeedleCount, bodyNeedle: BODY_NEEDLE, bodyNeedleCount, commonWord: COMMON_WORD };
}
