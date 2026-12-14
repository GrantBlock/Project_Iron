// SPDX-License-Identifier: AGPL-3.0-only
// T7 (Lydia): the hand-checked set of invented notes the search tests run on, and the answers a person worked out by looking at it
// (the `HAND` table: typed on purpose, checked against the slow oracle in test/t7-support.test.ts). Three libraries as the T6 e2e has:
// `lib-local` "Plant Notes" (Local), `lib-shop` "Shop notes" (Local), `lib-shared` "Plant" (Shared). Node side only. Contract: test/T7-CONTRACT.md.
import type { T4Seed } from "./t4-fake-bridge";
import { filler } from "./t6-fixtures";
import type { Doc } from "./t7-oracle";

export const LOCAL = "lib-local";
export const SHOP = "lib-shop";
export const SHARED = "lib-shared";
export const LOCAL_NAME = "Plant Notes";
export const SHOP_NAME = "Shop notes";
export const SHARED_NAME = "Plant";

const note = (o: { aliases?: string[]; tags?: string[]; updated?: string }, body: string): string => {
  const fm: string[] = [];
  if (o.aliases) fm.push(`aliases: [${o.aliases.join(", ")}]`);
  if (o.tags) fm.push(`tags: [${o.tags.join(", ")}]`);
  if (o.updated) fm.push(`updated: ${o.updated}`);
  return fm.length ? `---\n${fm.join("\n")}\n---\n${body}` : body;
};

/** Keys are `<library>:<path>`; the short names are the ones the comments of the HAND table use. */
export const N = {
  L1: `${LOCAL}:Projects/Pump skid notes.md`,
  L2: `${LOCAL}:Projects/Conveyor retrofit.md`,
  L3: `${LOCAL}:Projects/Archive/Old guide rails.md`,
  L4: `${LOCAL}:Daily/2026-12-11.md`,
  L5: `${LOCAL}:Reference/Line 3 guides.md`,
  L6: `${LOCAL}:Inbox/Quick thought.md`,
  L7: `${LOCAL}:Reference/Long log.md`,
  L8: `${LOCAL}:Reference/Line 3 jam review.md`,
  S1: `${SHOP}:Printers/Filament.md`,
  S2: `${SHOP}:Shop rules.md`,
  S3: `${SHOP}:Printers/Printer enclosure.md`,
  H1: `${SHARED}:Specs/Drive spec.md`,
  H2: `${SHARED}:Handbook.md`,
  H3: `${SHARED}:Meetings/Meeting 12-11.md`,
} as const;
export type Short = keyof typeof N;

/** The line of L7 the "zebra" test opens at: far below the fold of a 900 px window. */
export const ZEBRA_LINE_TEXT = "The zebra gauge reads 3.3 V after the retrofit.";

const TEXTS: Record<Short, string> = {
  L1: note({ aliases: ["Pump skid", "PSK"], tags: ["pump", "plant/line-2"], updated: "2026-12-10T09:00:00.000Z" }, "# Pump skid notes\n\nThe side guide gap is 11-1/4 inch.\n\n## Wiring plan\n\nPanel B, 24 V. #pump-inline\n"),
  L2: note({ tags: ["conveyor", "plant/line-3"], updated: "2026-12-12T09:00:00.000Z" }, "# Conveyor retrofit\n\nTarget speed 40 ft/min at the infeed.\nThe guide spacing follows the Line 3 guides note.\nOrder UHMW wear strip.\n"),
  L3: note({ tags: ["archive"], updated: "2026-11-02T09:00:00.000Z" }, "# Old guide rails\n\nReplaced with UHMW in 2024.\n"),
  L4: note({ updated: "2026-12-11T18:30:00.000Z" }, "# 2026-12-11\n\nWalked the line. Measured the guide gap at rollers 12 to 16.\nTalked to the vendor about wear strip.\n"),
  L5: note({ aliases: ["Guide spacing"], tags: ["plant/line-3", "reference"], updated: "2026-10-20T09:00:00.000Z" }, "# Line 3 guides\n\n## Spacing rules\n\nGuide spacing is 11-1/4 inch at the infeed.\n\nSee also the pump.\n"),
  L6: "# Quick thought\n\nMaybe a wider guide bracket? #idea\n",
  L7: note({ tags: ["log"], updated: "2026-12-05T09:00:00.000Z" }, `# Long log\n\n${filler(70)}\n${ZEBRA_LINE_TEXT}\n\n## Wrap up\n\nNothing else.\n`),
  L8: note({ tags: ["plant/line-3", "jam"], updated: "2026-12-12T08:00:00.000Z" }, "# Line 3 jam review\n\nJam forms past roller 14 when the infeed runs fast.\n"),
  S1: note({ tags: ["printing"], updated: "2026-12-09T00:00:00.000Z" }, "# Filament\n\nPLA, 1.75 mm. Filament guide tube rubs the door hinge.\n"),
  S2: note({ updated: "2026-09-01T09:00:00.000Z" }, "# Shop rules\n\nSafety glasses on at the bench.\n"),
  S3: note({ tags: ["printing"], updated: "2026-12-13T23:59:59.000Z" }, "# Printer enclosure\n\nReroute the guide tube left. Pump not involved.\n"),
  H1: note({ tags: ["drive", "plant/line-3"], updated: "2026-12-08T09:00:00.000Z" }, "# Drive spec\n\nTwo horsepower. Guide rail motor, see [[Pump skid notes]].\n"),
  H2: note({ updated: "2026-12-01T09:00:00.000Z" }, "# Handbook\n\nStart here. Safety first. Guide gap rules live in Line 3 guides.\n"),
  H3: note({ tags: ["meeting", "pumping"], updated: "2026-12-11T10:00:00.000Z" }, "# Meeting 12-11\n\nSite visit. Measure guide gap before ordering wear strip.\n"),
};

const split = (key: string) => {
  const i = key.indexOf(":");
  return { library: key.slice(0, i), path: key.slice(i + 1) };
};
const scopeOf = (library: string): "local" | "shared" => (library === SHARED ? "shared" : "local");

export const DOCS: Doc[] = (Object.keys(N) as Short[]).map((k) => ({ ...split(N[k]), scope: scopeOf(split(N[k]).library), text: TEXTS[k] }));
export const textOf = (k: Short): string => TEXTS[k];
export const docOf = (k: Short): Doc => DOCS.find((d) => `${d.library}:${d.path}` === N[k])!;
export const keys = (...ks: Short[]): string[] => ks.map((k) => N[k]).sort();
export const TOTAL = DOCS.length;

/** The seed of the browser fake bridge (three libraries, the Shared one online). */
export function t7Seed(): T4Seed {
  const files = (lib: string) => Object.fromEntries(DOCS.filter((d) => d.library === lib).map((d) => [d.path, d.text]));
  return {
    host: "online",
    libraries: [
      { id: LOCAL, name: LOCAL_NAME, scope: "local", files: files(LOCAL) },
      { id: SHOP, name: SHOP_NAME, scope: "local", files: files(SHOP) },
      { id: SHARED, name: SHARED_NAME, scope: "shared", files: files(SHARED) },
    ],
  };
}

/**
 * What a person worked out from the files above, by hand, for each query and filter set. `titles` is the order where the order is
 * a rule (title match first); `set` is the set otherwise. Checked against the oracle by test/t7-support.test.ts.
 */
export interface Hand { query: string; filters?: { scope?: "local" | "shared"; library?: string; folder?: string; tag?: string; updatedFrom?: string; updatedTo?: string }; set: Short[] }
export const HAND: Record<string, Hand> = {
  // "guide" starts a word in every note but Shop rules (S2) and Long log (L7); "Line 3 guides" counts: "guides" starts with "guide".
  guide: { query: "guide", set: ["L1", "L2", "L3", "L4", "L5", "L6", "S1", "S3", "H1", "H2", "H3"] },
  guideLocal: { query: "guide", filters: { scope: "local" }, set: ["L1", "L2", "L3", "L4", "L5", "L6", "S1", "S3"] },
  guideShared: { query: "guide", filters: { scope: "shared" }, set: ["H1", "H2", "H3"] },
  guideShop: { query: "guide", filters: { library: SHOP }, set: ["S1", "S3"] },
  guidePlantNotes: { query: "guide", filters: { library: LOCAL }, set: ["L1", "L2", "L3", "L4", "L5", "L6"] },
  guideProjects: { query: "guide", filters: { folder: "Projects" }, set: ["L1", "L2", "L3"] },
  guideArchive: { query: "guide", filters: { folder: "Projects/Archive" }, set: ["L3"] },
  guidePrinters: { query: "guide", filters: { folder: "Printers" }, set: ["S1", "S3"] },
  guideReference: { query: "guide", filters: { folder: "Reference" }, set: ["L5"] },
  guideTagPlant: { query: "guide", filters: { tag: "plant" }, set: ["L1", "L2", "L5", "H1"] },
  guideTagLine3: { query: "guide", filters: { tag: "plant/line-3" }, set: ["L2", "L5", "H1"] },
  guideTagPump: { query: "guide", filters: { tag: "pump" }, set: ["L1"] },
  guideTagIdea: { query: "guide", filters: { tag: "idea" }, set: ["L6"] },
  guideDates: { query: "guide", filters: { updatedFrom: "2026-12-09", updatedTo: "2026-12-12" }, set: ["L1", "L2", "L4", "S1", "H3"] },
  guideFrom1211: { query: "guide", filters: { updatedFrom: "2026-12-11" }, set: ["L2", "L4", "S3", "H3"] },
  guideTo1130: { query: "guide", filters: { updatedTo: "2026-11-30" }, set: ["L3", "L5"] },
  guideOneDay: { query: "guide", filters: { updatedFrom: "2026-12-12", updatedTo: "2026-12-12" }, set: ["L2"] },
  guideLastDay: { query: "guide", filters: { updatedFrom: "2026-12-13", updatedTo: "2026-12-13" }, set: ["S3"] },
  guideWide: { query: "guide", filters: { updatedFrom: "2026-12-09", updatedTo: "2026-12-13" }, set: ["L1", "L2", "L4", "S1", "S3", "H3"] },
  guideAnyDate: { query: "guide", filters: { updatedFrom: "2000-01-01" }, set: ["L1", "L2", "L3", "L4", "L5", "S1", "S3", "H1", "H2", "H3"] },
  guideSharedPlant: { query: "guide", filters: { scope: "shared", tag: "plant" }, set: ["H1"] },
  guideCombo: { query: "guide", filters: { library: LOCAL, folder: "Projects", updatedFrom: "2026-12-11" }, set: ["L2"] },
  // No query: the filters alone list notes.
  tagPlant: { query: "", filters: { tag: "plant" }, set: ["L1", "L2", "L5", "L8", "H1"] },
  tagLine3: { query: "", filters: { tag: "plant/line-3" }, set: ["L2", "L5", "L8", "H1"] },
  scopeSharedOnly: { query: "", filters: { scope: "shared" }, set: ["H1", "H2", "H3"] },
  hashTag: { query: "#idea", set: ["L6"] },
  hashTagAndWord: { query: "#plant guide", set: ["L1", "L2", "L5", "H1"] },
  // Words and ranking.
  pump: { query: "pump", set: ["L1", "L5", "S3", "H1", "H3"] },
  spacing: { query: "spacing", set: ["L2", "L5"] },
  guideSpacing: { query: "guide spacing", set: ["L2", "L5"] },
  wearStrip: { query: "wear strip", set: ["L2", "L4", "H3"] },
  psk: { query: "psk", set: ["L1"] },
  wiring: { query: "wiring", set: ["L1"] },
  inch: { query: "11-1/4 inch", set: ["L1", "L5"] },
  retrofit: { query: "retrofit", set: ["L2", "L7"] },
  zebra: { query: "zebra", set: ["L7"] },
  filler: { query: "filler", set: ["L7"] },
  upper: { query: "GUIDE", set: ["L1", "L2", "L3", "L4", "L5", "L6", "S1", "S3", "H1", "H2", "H3"] },
  infix: { query: "ump", set: [] },
  nothing: { query: "zzzz", set: [] },
};
