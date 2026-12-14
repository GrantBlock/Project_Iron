// SPDX-License-Identifier: AGPL-3.0-only
// Invented notes for the T6 tests (Lydia): the unit vault (test/t6-*.test.ts), the three libraries of the browser e2e
// (e2e/t6-*.spec.ts, on the T4 fake bridge), the Electron library, and the helpers that COMPUTE the expected numbers from the
// files, so no count is typed twice. Node side only. Contract: test/T6-CONTRACT.md. No real names, hosts or addresses.
import { collectTags, parseNote } from "../src/model";
import type { T4Seed } from "./t4-fake-bridge";

export { LOCAL, SHARED, SHOP, stem } from "./t4-fixtures";

const enc = (s: string) => new TextEncoder().encode(s);
export const lines = (...l: string[]): string => l.join("\n");
/** `n` filler lines (each a paragraph), so what follows is below the fold of a 900 px window. */
export const filler = (n: number, word = "filler"): string => Array.from({ length: n }, (_, i) => `Line ${i + 1} of ${word}, only here to push the page down.\n`).join("\n");
/** 1-based line of the first line of `text` that contains `needle` (the whole file, front matter included). */
export const lineOf = (text: string, needle: string): number => {
  const i = text.split("\n").findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`no line with ${needle}`);
  return i + 1;
};

// ---------------------------------------------------------------------------------------------------------------------
// The unit vault (Vitest). `Record<path, file text>`, paths library-relative.
// ---------------------------------------------------------------------------------------------------------------------
export const PUMP_TEXT = lines(
  "---",
  "id: 01JF3Z8K6Q2W9X7V4T0RMB5N1D",
  "aliases: [Pump skid, PSK]",
  "tags: [pump, plant/line-2]",
  "---",
  "# Pump skid notes",
  "",
  "Intro with #pump-inline and a link back: [[Pump skid notes#Wiring plan|self]].",
  "",
  "## Spacing rules",
  "",
  "Guide gap is 11-1/4 inch.",
  "",
  "## Wiring plan ##",
  "",
  "Panel B, 24 V. This paragraph has a block id. ^b12",
  "",
  "### Sub wiring",
  "",
);

export const VAULT: Record<string, string> = {
  "Index.md": lines("---", "id: 01JF3Z8K6Q2W9X7V4T0RMB5N1A", "tags: [hub]", "---", "# Index", "", "Start with [[Pump skid notes]].", ""),
  "Projects/Pump skid notes.md": PUMP_TEXT,
  "Pump skid.md": "# Pump skid\n\nA different note whose file name equals an alias of the pump note.\n",
  "Projects/Meeting.md": "# Meeting\n\n## Agenda\n\nProjects copy.\n",
  "Archive/Meeting.md": "# Meeting\n\n## Agenda\n\nArchive copy.\n",
  "Projects/Standup.md": "# Standup\n\nSee [[Meeting]].\n",
  "Projects/Deep/Wiring.md": "# Wiring\n\nSee [[Meeting]].\n",
  "Archive/Old plan.md": "# Old plan\n\nSee [[Meeting]].\n",
  "Projects/Conveyor retrofit.md": lines("---", "aliases: [CR retrofit, Conveyor]", "tags: [conveyor, triumph]", "---", "# Conveyor retrofit", "", "Drive: [[Line 3 guides]].", ""),
  "Line 3 guides.md": lines("---", "aliases: [Guides]", "---", "# Line 3 guides", "", "Gap 11-1/4 inch.", ""),
  "Rev 1.2.md": "# Rev 1.2\n\nA name with a dot.\n",
  "Alpha.md": lines("---", "aliases: [Dup]", "---", "# Alpha", ""),
  "Beta/Beta.md": lines("---", "aliases: [Dup]", "---", "# Beta", ""),
  "Notes/Linker.md": "# Linker\n\nA note in a folder of its own.\n",
};

/** A library for the cross-library cases (ISSUES 37): same note names in different libraries. */
export const LIB_A: Record<string, string> = { "Home.md": "# Home\n\n[[Only in B]] [[Both]] [[Nowhere]]\n", "Both.md": "# Both\n\nIn A.\n" };
export const LIB_B: Record<string, string> = { "Only in B.md": "# Only in B\n\nIn B.\n", "Both.md": "# Both\n\nIn B.\n", "Sub/Third.md": "# Third\n\nIn B.\n" };
export const LIB_C: Record<string, string> = { "Only in B.md": "# Only in B\n\nIn C.\n", "Third.md": "# Third\n\nIn C.\n" };

// ---------------------------------------------------------------------------------------------------------------------
// Numbers computed from files (never typed)
// ---------------------------------------------------------------------------------------------------------------------
/** The tags of one note as the ticket counts them: front matter and inline, one per note, case-insensitive; lower case. */
export function tagsOfText(text: string): string[] {
  return collectTags(parseNote(enc(text))).map((t) => t.toLowerCase());
}
/** Number of notes that carry each tag exactly as written (`plant/line-2` counts for itself only). */
export function expectedTagCounts(texts: Iterable<string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of texts) for (const tag of new Set(tagsOfText(t))) out[tag] = (out[tag] ?? 0) + 1;
  return out;
}
export interface ExpectedTagNode { tag: string; name: string; depth: number; count: number; children: ExpectedTagNode[] }
/** The tag tree of the left sidebar: a row's count is the number of notes carrying the tag or any tag below it. */
export function expectedTagTree(texts: Iterable<string>): ExpectedTagNode[] {
  const notesOf = new Map<string, Set<number>>();
  let n = 0;
  for (const t of texts) {
    n++;
    for (const tag of new Set(tagsOfText(t))) {
      const parts = tag.split("/");
      for (let i = 1; i <= parts.length; i++) {
        const k = parts.slice(0, i).join("/");
        if (!notesOf.has(k)) notesOf.set(k, new Set());
        notesOf.get(k)!.add(n);
      }
    }
  }
  const build = (prefix: string, depth: number): ExpectedTagNode[] => {
    const names = new Set<string>();
    for (const k of notesOf.keys()) if (prefix === "" ? true : k.startsWith(prefix + "/")) names.add((prefix === "" ? k : k.slice(prefix.length + 1)).split("/")[0]);
    return [...names]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((name) => {
        const tag = prefix === "" ? name : `${prefix}/${name}`;
        return { tag, name, depth, count: notesOf.get(tag)?.size ?? 0, children: build(tag, depth + 1) };
      });
  };
  return build("", 0);
}
/** Text with every link span blanked: two texts that differ only inside links are equal after this (the byte-diff check). */
export const maskLinks = (text: string): string => text.replace(/!?\[\[[^\]\n]*\]\]/g, "\u0000").replace(/\]\((?:<[^>\n]*>|[^)\n]*)\)/g, "](\u0000)");

// ---------------------------------------------------------------------------------------------------------------------
// The e2e libraries (T4 fake bridge): Local "Plant Notes", Local "Shop notes", Shared "Plant"
// ---------------------------------------------------------------------------------------------------------------------
const PUMP_FM = lines("---", "id: 01JF3Z8K6Q2W9X7V4T0RMB5N1D", "created: 2026-12-10T09:00:00Z", "updated: 2026-12-10T09:30:00Z", "aliases: [Pump skid, PSK]", "tags: [pump, plant/line-2]", "---");

/** Long on purpose: "Spacing rules" is near line 80 and "Wiring plan" near line 110 of a 900 px window; the block id sits below "Wiring plan". */
export const pumpText = (o: { self?: string; title?: string } = {}): string =>
  lines(
    PUMP_FM,
    `# ${o.title ?? "Pump skid notes"}`,
    "",
    `Intro with #pump-inline and a link to the wiring: [[${o.self ?? "Pump skid notes"}#Wiring plan|self wiring]].`,
    "",
    filler(70, "pump intro"),
    "## Spacing rules",
    "",
    "Guide gap is 11-1/4 inch at the infeed.",
    "",
    filler(25, "pump spacing"),
    "## Wiring plan",
    "",
    "Panel B, 24 V. This paragraph has a block id. ^b12",
    "",
    filler(15, "pump wiring"),
  );
export const E2E_PUMP = pumpText();

/** The Index note; `indexText({ name: "Pump skid", lower: "Pump skid" })` is what it must read after the pump note is renamed. */
export const indexText = (o: { name?: string; lower?: string; folder?: string; oldPlan?: string } = {}): string => {
  const name = o.name ?? "Pump skid notes";
  const lower = o.lower ?? "pump skid notes";
  const folder = o.folder ?? "Projects";
  const enc = name.replace(/ /g, "%20");
  return lines(
    "---",
    "id: 01JF3Z8K6Q2W9X7V4T0RMB5N1A",
    "tags: [hub]",
    "---",
    "# Index",
    "",
    `Names: [[${name}]] and [[${lower}|lowercase label]].`,
    `Label and heading: [[${name}|the pump]] and [[${name}#Spacing rules|spacing]].`,
    `Block: [[${name}#^b12|block twelve]]`,
    "Aliases: [[CR retrofit]] and [[PSK|pump alias]]",
    `Path: [[${folder}/${name}]]`,
    `Markdown: [pump](${folder}/${enc}.md) and [pump spacing](<${folder}/${name}.md#Spacing rules>)`,
    "Not links: `[[Pump skid notes]]`",
    "Missing: [[Ghost note]]",
    `Others: [[Line 3 guides]], [[${o.oldPlan ?? "Old plan"}]], [[Drive spec]]`,
    "",
    "```",
    "[[Pump skid notes]]",
    "```",
    "",
    `Embed (last: the embedded note is drawn under this line): ![[${name}]]`,
    "",
  );
};
export const E2E_INDEX = indexText();

export const E2E_CONVEYOR = lines(
  "---",
  "id: 01JF3Z8K6Q2W9X7V4T0RMB5N1E",
  "created: 2026-12-10T09:00:00Z",
  "updated: 2026-12-10T09:30:00Z",
  "# Owner note: keep this comment",
  "status: Active          # kept as is",
  "due: 2027-01-02",
  "tags: [conveyor, triumph]",
  "aliases: [CR retrofit]",
  "source: { app: frag, ref: abc-1 }",
  "ai: manual",
  "---",
  "# Conveyor retrofit",
  "",
  "Drive sizing: [[Line 3 guides]]. Pump: [[Pump skid notes]]. Tags #conveyor #plant/line-2 and #Triumph (same tag as the front matter, other case).",
  "",
);

export const localFiles6 = (): Record<string, string> => ({
  "Index.md": E2E_INDEX,
  "Line 3 guides.md": lines("---", "aliases: [Guides]", "---", "# Line 3 guides", "", "Guide gap is 11-1/4 inch at the infeed. #plant/line-3 #plant", ""),
  "VFD sizing.md": lines("---", "title: Drive sizing guide", "---", "# VFD sizing", "", "Two horsepower at 230 V.", ""),
  "Projects/Pump skid notes.md": E2E_PUMP,
  "Projects/Conveyor retrofit.md": E2E_CONVEYOR,
  "Projects/Meeting.md": "# Meeting\n\n## Agenda\n\nProjects copy of the meeting note.\n",
  "Projects/Standup.md": "# Standup\n\nAgenda: [[Meeting]] and [[Meeting#Agenda|the agenda]].\n",
  "Archive/Meeting.md": "# Meeting\n\n## Agenda\n\nArchive copy of the meeting note.\n",
  "Archive/Old plan.md": "# Old plan\n\nSuperseded. See [[Meeting]].\n",
  "Daily/2026-12-11.md": lines("# 2026-12-11", "", "Walked the line. #daily #pump", "Pump: [[Pump skid notes]]", "Not a tag: https://example.com/page#frag and `#fakeinline`.", "", "```", "#fencedtag", "```", ""),
  "Projects/Long log.md": lines("# Long log", "", filler(90, "log"), "Checked the pump skid: [[Pump skid notes]] again.", ""),
  "zeta/Last.md": lines("---", "tags: last, extra", "---", "# Last", "", "A folder to move notes into. #plant", ""),
});
export const shopFiles6 = (): Record<string, string> => ({
  "Pump skid notes.md": "# Pump skid notes\n\nThe shop's own copy. Itself: [[Pump skid notes]]. Guide: [[Line 3 guides]]. #shop\n",
  "Printers/Filament.md": "# Filament\n\nPLA, 1.75 mm. #shop #3d/print\n",
});
export const sharedFiles6 = (): Record<string, string> => ({
  "Handbook.md": "# Handbook\n\nSee [[Drive spec]] and [[Index]]. #handbook\n",
  "Specs/Drive spec.md": "# Drive spec\n\nPump: [[Pump skid notes]]. Handbook: [[Handbook]]. Gone: [[Nowhere]]. #drive #plant\n",
});

export function t6Seed(): T4Seed {
  return {
    host: "online",
    libraries: [
      { id: "lib-local", name: "Plant Notes", scope: "local", files: localFiles6() },
      { id: "lib-shop", name: "Shop notes", scope: "local", files: shopFiles6() },
      { id: "lib-shared", name: "Plant", scope: "shared", files: sharedFiles6() },
    ],
  };
}
/** Every note text of the seed, all libraries. */
export const allTexts = (seed: T4Seed = t6Seed()): string[] => seed.libraries.flatMap((l) => Object.values(l.files).filter((v): v is string => typeof v === "string"));

/** What `state().index` must say about the seed's notes and tags (links and unresolved: see T6-CONTRACT.md "Numbers"). */
export const noteCount = (seed: T4Seed = t6Seed()): number => seed.libraries.reduce((n, l) => n + Object.keys(l.files).filter((p) => /\.md$/i.test(p)).length, 0);
