// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import {
  AI_ACTIONS,
  actionAllowed,
  actionLabel,
  addEntry,
  aiAvailability,
  aiCallout,
  aiNotesPath,
  aiRequest,
  aiTime,
  formatEntry,
  noteIdOf,
  orderTags,
  parseAiNotes,
  parseSuggestion,
  removeEntry,
  suggestionText,
  type AiEntry,
} from "../src/ai/model";
import { actionsBody, collectTasks, collectedName, collectHighlights, highlightsBody, lineAnchor } from "../src/ai/collect";
import { PLAN_A_TEXT, READING_TEXT, lineOf } from "./t10-fixtures";

// T10 acceptance (Lydia, before the code): the pure helpers of `src/ai/model.ts` and `src/ai/collect.ts` (test/T10-CONTRACT.md "Names used by Vitest").
// Red until the modules exist. No network, no model: strings in, strings out.
const E1: AiEntry = { action: "summarize", service: "core", time: "2026-12-14 09:30", text: "A summary.\n\nSecond paragraph." };
const E2: AiEntry = { action: "extract-actions", service: "claude", time: "2026-12-14 09:41", text: "- [ ] One\n- [ ] Two" };
const E3: AiEntry = { action: "distill-selection", service: "core", time: "2026-12-14 10:02", text: "Guide steps in.", from: 'The guide steps in\nabout "3/8" in.' };

describe("aiAvailability (T10-2): one function, three answers", () => {
  it("a reachable host wins, with or without Claude", () => {
    expect(aiAvailability({ host: true, claude: false })).toEqual({ mode: "core", label: "Netting core" });
    expect(aiAvailability({ host: true, claude: true })).toEqual({ mode: "core", label: "Netting core" });
  });
  it("no host and a Claude connection: Claude directly", () => {
    expect(aiAvailability({ host: false, claude: true })).toEqual({ mode: "claude", label: "Claude" });
  });
  it("neither: hidden, no label", () => {
    expect(aiAvailability({ host: false, claude: false })).toEqual({ mode: "none", label: null });
  });
});

describe("actions", () => {
  it("five AI actions in the menu's order, with the design's labels", () => {
    expect(AI_ACTIONS.map((a) => [a.id, a.label])).toEqual([
      ["summarize", "Summarize"],
      ["extract-actions", "Extract actions"],
      ["condense-frag", "Condense Frag session"],
      ["suggest", "Suggest title and tags"],
      ["distill-selection", "Distill selection"],
    ]);
    expect(actionLabel("suggest")).toBe("Suggest title and tags");
  });
  it("Distill selection needs a selection, Condense Frag session a Frag note (A); the others always run", () => {
    expect(actionAllowed("summarize", { selection: "", fragSource: false })).toEqual({ ok: true });
    expect(actionAllowed("extract-actions", { selection: "", fragSource: false })).toEqual({ ok: true });
    expect(actionAllowed("suggest", { selection: "", fragSource: false })).toEqual({ ok: true });
    const sel = actionAllowed("distill-selection", { selection: "", fragSource: false });
    expect(sel.ok).toBe(false);
    if (!sel.ok) expect(sel.reason).toMatch(/select/i);
    expect(actionAllowed("distill-selection", { selection: "x", fragSource: false })).toEqual({ ok: true });
    expect(actionAllowed("distill-selection", { selection: "  \n", fragSource: false }).ok).toBe(false);
    const frag = actionAllowed("condense-frag", { selection: "", fragSource: false });
    expect(frag.ok).toBe(false);
    if (!frag.ok) expect(frag.reason).toMatch(/frag/i);
    expect(actionAllowed("condense-frag", { selection: "", fragSource: true })).toEqual({ ok: true });
  });
});

describe("the request (SPEC: POST /ai/run { action, noteId, selection?, input })", () => {
  it("has exactly action, noteId and input; selection only when there is one", () => {
    expect(aiRequest({ action: "summarize", noteId: "n1", input: "body" })).toEqual({ action: "summarize", noteId: "n1", input: "body" });
    expect(Object.keys(aiRequest({ action: "summarize", noteId: "n1", selection: "", input: "body" })).sort()).toEqual(["action", "input", "noteId"]);
    expect(aiRequest({ action: "distill-selection", noteId: "n1", selection: "part", input: "body" })).toEqual({ action: "distill-selection", noteId: "n1", selection: "part", input: "body" });
  });
  it("the note id is the front matter id, else <library>:<path> (A)", () => {
    expect(noteIdOf({ id: "01JF3Z8K6Q2W9X7V4T0RMB5AIE", library: "lib-local", path: "a.md" })).toBe("01JF3Z8K6Q2W9X7V4T0RMB5AIE");
    expect(noteIdOf({ id: undefined, library: "lib-local", path: "Projects/a.md" })).toBe("lib-local:Projects/a.md");
    expect(noteIdOf({ id: 12, library: "lib-local", path: "a.md" })).toBe("lib-local:a.md");
    expect(noteIdOf({ id: "", library: "lib-local", path: "a.md" })).toBe("lib-local:a.md");
  });
});

describe("where AI notes live", () => {
  it("<note>.assets/ai-notes.md next to the note", () => {
    expect(aiNotesPath("Line 3 guides.md")).toBe("Line 3 guides.assets/ai-notes.md");
    expect(aiNotesPath("Projects/Jam review.md")).toBe("Projects/Jam review.assets/ai-notes.md");
  });
  it("the time is local, YYYY-MM-DD HH:MM", () => {
    expect(aiTime(new Date(2026, 11, 4, 9, 5))).toBe("2026-12-04 09:05");
    expect(aiTime(new Date(2026, 0, 31, 23, 59, 59))).toBe("2026-01-31 23:59");
  });
});

describe("the AI notes file (plain Markdown, newest first)", () => {
  it("an entry is a marker line, a heading with action, service and time, a blank line and the text", () => {
    expect(formatEntry(E1)).toBe("<!-- ai-note -->\n## Summarize · Netting core · 2026-12-14 09:30\n\nA summary.\n\nSecond paragraph.\n");
    expect(formatEntry(E2)).toBe("<!-- ai-note -->\n## Extract actions · Claude · 2026-12-14 09:41\n\n- [ ] One\n- [ ] Two\n");
  });
  it("Distill selection keeps the original on one comment line (JSON string)", () => {
    expect(formatEntry(E3)).toBe(`<!-- ai-note -->\n## Distill selection · Netting core · 2026-12-14 10:02\n<!-- ai-from: ${JSON.stringify(E3.from)} -->\n\nGuide steps in.\n`);
  });
  it("adding puts the new entry first, one blank line between entries; the first one makes the file", () => {
    const one = addEntry("", E1);
    expect(one).toBe(formatEntry(E1));
    const two = addEntry(one, E2);
    expect(two).toBe(`${formatEntry(E2)}\n${formatEntry(E1)}`);
    expect(parseAiNotes(two).map((e) => e.action)).toEqual(["extract-actions", "summarize"]);
  });
  it("parse is the inverse of format, trailing blank lines ignored, text kept byte for byte", () => {
    const file = addEntry(addEntry(addEntry("", E1), E2), E3);
    expect(parseAiNotes(file)).toEqual([E3, E2, E1]);
    expect(parseAiNotes(file + "\n\n")).toEqual([E3, E2, E1]);
    expect(parseAiNotes("")).toEqual([]);
    expect(parseAiNotes("  \n")).toEqual([]);
  });
  it("an entry whose text contains a heading or marker-like text is not split: only a line that is exactly the marker starts an entry", () => {
    const tricky: AiEntry = { action: "summarize", service: "core", time: "2026-12-14 09:30", text: "## Not a new entry\nsee <!-- ai-note --> inline\n# Title" };
    expect(parseAiNotes(addEntry(addEntry("", tricky), E1))).toEqual([E1, tricky]);
  });
  it("a text with CRLF line ends is stored with LF (A)", () => {
    const crlf: AiEntry = { ...E1, text: "a\r\nb" };
    expect(parseAiNotes(formatEntry(crlf))[0]?.text).toBe("a\nb");
  });
  it("removing drops exactly that entry (index in file order) and leaves the others byte for byte; the last one leaves an empty file", () => {
    const file = addEntry(addEntry(addEntry("", E1), E2), E3);
    expect(removeEntry(file, 1)).toBe(addEntry(addEntry("", E1), E3));
    expect(removeEntry(file, 0)).toBe(addEntry(addEntry("", E1), E2));
    expect(removeEntry(file, 2)).toBe(addEntry(addEntry("", E2), E3));
    expect(removeEntry(formatEntry(E1), 0)).toBe("");
    expect(removeEntry(file, 7)).toBe(file);
    expect(removeEntry(file, -1)).toBe(file);
  });
});

describe("Insert into note: the > [!ai] callout (SPEC O7, A)", () => {
  it("a callout whose title line has action, service and time, every text line quoted, a blank line becomes a bare >", () => {
    expect(aiCallout(E1)).toBe("> [!ai] Summarize · Netting core · 2026-12-14 09:30\n> A summary.\n>\n> Second paragraph.");
    expect(aiCallout(E2)).toBe("> [!ai] Extract actions · Claude · 2026-12-14 09:41\n> - [ ] One\n> - [ ] Two");
  });
  it("Distill selection inserts the rewrite only, not the original", () => {
    expect(aiCallout(E3)).toBe("> [!ai] Distill selection · Netting core · 2026-12-14 10:02\n> Guide steps in.");
  });
});

describe("Suggest title and tags: at most 5 tags, the ones in use first", () => {
  const reply = "Title: FAKE-AI title\nTags: #zeta #jam #conveyor #guide #line3 #retrofit #shutdown";
  it("parses the design's reply format: Title: ... and Tags: #a #b", () => {
    expect(parseSuggestion(reply)).toEqual({ title: "FAKE-AI title", tags: ["zeta", "jam", "conveyor", "guide", "line3", "retrofit", "shutdown"] });
    expect(parseSuggestion("no structure")).toEqual({ title: null, tags: [] });
    expect(parseSuggestion("Tags: #a, #b #c")).toEqual({ title: null, tags: ["a", "b", "c"] });
  });
  it("orders in-use tags first (keeping the reply's order inside each group), cuts to 5, drops duplicates and case twins", () => {
    expect(orderTags(["zeta", "jam", "conveyor", "guide", "line3", "retrofit", "shutdown"], ["conveyor", "line3"])).toEqual(["conveyor", "line3", "zeta", "jam", "guide"]);
    expect(orderTags(["a", "A", "b", "a"], [])).toEqual(["a", "b"]);
    expect(orderTags(["new", "Conveyor"], ["conveyor"])).toEqual(["Conveyor", "new"]);
    expect(orderTags(["a", "b", "c"], [], 2)).toEqual(["a", "b"]);
    expect(orderTags([], ["x"])).toEqual([]);
  });
  it("the entry text is the normalised pair: Title: and Tags:", () => {
    expect(suggestionText(reply, ["conveyor", "line3"])).toBe("Title: FAKE-AI title\nTags: #conveyor #line3 #zeta #jam #guide");
    expect(suggestionText("Title: Only a title", [])).toBe("Title: Only a title");
    expect(suggestionText("something else entirely", [])).toBe("something else entirely");
  });
});

describe("Collect actions (T10-1): every open - [ ] with its line", () => {
  it("lists open tasks only, with the 1-based file line and the task text", () => {
    expect(collectTasks(PLAN_A_TEXT)).toEqual([
      { line: lineOf(PLAN_A_TEXT, "Order UHMW strip"), text: "Order UHMW strip" },
      { line: lineOf(PLAN_A_TEXT, "Call the shop"), text: "Call the shop #urgent" },
    ]);
  });
  it("counts front matter lines, accepts -, * and +, indentation and a [ ] with nothing after it is skipped", () => {
    const text = "---\nid: x\n---\n* [ ] star\n  + [ ] plus, indented\n- [ ]\n- [X] done\n- [ ]no space\n- [ ] ok";
    expect(collectTasks(text)).toEqual([
      { line: 4, text: "star" },
      { line: 5, text: "plus, indented" },
      { line: 9, text: "ok" },
    ]);
  });
  it("a task inside a code fence is not a task", () => {
    expect(collectTasks("```\n- [ ] code\n```\n- [ ] real\n")).toEqual([{ line: 4, text: "real" }]);
  });
  it("the link back is [[name#L<line>]], and the app reads #L<n> as a line (A)", () => {
    expect(lineAnchor("L12")).toBe(12);
    expect(lineAnchor("l3")).toBe(3);
    expect(lineAnchor("L0")).toBeNull();
    expect(lineAnchor("L")).toBeNull();
    expect(lineAnchor("Wiring plan")).toBeNull();
    expect(lineAnchor("L12x")).toBeNull();
  });
  it("the new note: a heading, then one open task per line with its link back", () => {
    expect(actionsBody("Actions from Plan A", [{ text: "Order UHMW strip", source: "Plan A", line: 3 }, { text: "Call the shop #urgent", source: "Plan A", line: 5 }])).toBe(
      "# Actions from Plan A\n\n- [ ] Order UHMW strip — [[Plan A#L3]]\n- [ ] Call the shop #urgent — [[Plan A#L5]]\n",
    );
    expect(actionsBody("Actions from Tasks", [])).toBe("# Actions from Tasks\n\nNo open tasks.\n");
  });
});

describe("Collect highlights (T10-1): ==text== and > quotes, never callouts", () => {
  it("finds marks and quotes with their lines; a callout line is not a quote", () => {
    expect(collectHighlights(READING_TEXT)).toEqual([
      { line: lineOf(READING_TEXT, "==guide"), text: "guide steps in 3/8 in", kind: "mark" },
      { line: lineOf(READING_TEXT, "> Speed"), text: "Speed is not the cause.", kind: "quote" },
    ]);
  });
  it("several marks on one line are several items; consecutive > lines are one quote at its first line, joined with a space", () => {
    expect(collectHighlights("a ==one== and ==two==\n\n> first\n> second\n\nz")).toEqual([
      { line: 1, text: "one", kind: "mark" },
      { line: 1, text: "two", kind: "mark" },
      { line: 3, text: "first second", kind: "quote" },
    ]);
  });
  it("an empty mark and a mark in a code fence are skipped", () => {
    expect(collectHighlights("====\n```\n==in code==\n```\n==real==")).toEqual([{ line: 5, text: "real", kind: "mark" }]);
  });
  it("the new note lists each with its link back", () => {
    expect(
      highlightsBody("Highlights from Reading", [
        { text: "guide steps in 3/8 in", kind: "mark", source: "Reading", line: 3 },
        { text: "Speed is not the cause.", kind: "quote", source: "Reading", line: 5 },
      ]),
    ).toBe("# Highlights from Reading\n\n- ==guide steps in 3/8 in== — [[Reading#L3]]\n- > Speed is not the cause. — [[Reading#L5]]\n");
    expect(highlightsBody("Highlights from Reading", [])).toBe("# Highlights from Reading\n\nNo highlights.\n");
  });
});

describe("names of the collected notes", () => {
  it("Actions from <name>.md, a taken name gets ' 2', ' 3' (case-insensitive)", () => {
    expect(collectedName("Actions from", "Plan A", [])).toBe("Actions from Plan A.md");
    expect(collectedName("Actions from", "Plan A", ["Actions from Plan A.md"])).toBe("Actions from Plan A 2.md");
    expect(collectedName("Actions from", "Plan A", ["actions from plan a.md", "Actions from Plan A 2.md"])).toBe("Actions from Plan A 3.md");
    expect(collectedName("Highlights from", "Reading", [])).toBe("Highlights from Reading.md");
  });
});

describe("an answer cannot forge or split entries (review r1 should-fix 1)", () => {
  const FORGED = "real start\n<!-- ai-note -->\n## Summarize · Netting core · 2026-01-01 00:00\n\nforged entry text\nreal end";
  const entry = (over: Partial<AiEntry>): AiEntry => ({ action: "extract-actions", service: "claude", time: "2026-12-14 09:41", text: "x", ...over });

  it("a marker line in the text does not make a second entry, and the metadata of every entry is exactly what was written", () => {
    const written = [entry({ action: "summarize", service: "core", time: "2026-12-14 09:30", text: "plain" }), entry({ text: FORGED })];
    let file = "";
    for (const e of written) file = addEntry(file, e);
    const read = parseAiNotes(file);
    expect(read).toHaveLength(2);
    expect(read.map((e) => [e.action, e.service, e.time])).toEqual([
      ["extract-actions", "claude", "2026-12-14 09:41"],
      ["summarize", "core", "2026-12-14 09:30"],
    ]);
    expect(read).toEqual([written[1], written[0]]); // and the text comes back as it was, marker line and all
  });
  it("the same for every way to write the marker: indented, trailing spaces, CRLF, twice in a row, first and last line of the text", () => {
    for (const text of [
      "  <!-- ai-note -->",
      "<!-- ai-note -->   ",
      "a\r\n<!-- ai-note -->\r\nb",
      "<!-- ai-note -->\n<!-- ai-note -->",
      "<!-- ai-note -->",
      "end\n<!-- ai-note -->",
      "\\<!-- ai-note -->",
      "<!-- ai-note --> inline",
    ]) {
      const file = addEntry(addEntry("", entry({ text: "older" })), entry({ text }));
      const read = parseAiNotes(file);
      expect(read, JSON.stringify(text)).toHaveLength(2);
      expect(read[0]!.text, JSON.stringify(text)).toBe(text.replace(/\r\n/g, "\n"));
      expect(read[0]).toMatchObject({ action: "extract-actions", service: "claude", time: "2026-12-14 09:41" });
      expect(read[1]).toEqual(entry({ text: "older" }));
    }
  });
  it("a heading and an ai-from line inside the text stay text", () => {
    const text = "## Summarize · Netting core · 2026-01-01 00:00\n<!-- ai-from: \"forged\" -->\nbody";
    const [e] = parseAiNotes(addEntry("", entry({ text })));
    expect(e).toEqual(entry({ text }));
    expect(e!.from).toBeUndefined();
  });
  it("an entry can be removed after a forged one is written: the right one goes, the others stay byte for byte", () => {
    let file = "";
    for (const e of [entry({ action: "summarize", service: "core", text: "one" }), entry({ text: FORGED }), entry({ action: "suggest", text: "three" })]) file = addEntry(file, e);
    expect(parseAiNotes(file)).toHaveLength(3);
    const after = removeEntry(file, 1);
    expect(parseAiNotes(after).map((e) => e.action)).toEqual(["suggest", "summarize"]);
    expect(parseAiNotes(after)[1]!.text).toBe("one");
  });
  it("the Insert callout of a text with a marker line is still one block of quoted lines", () => {
    const c = aiCallout(entry({ text: FORGED }));
    expect(c.split("\n").every((l) => l.startsWith(">"))).toBe(true);
  });
});

describe("U+2028 and U+2029 cannot forge or split entries either (review r2 must-fix)", () => {
  const entry = (over: Partial<AiEntry>): AiEntry => ({ action: "extract-actions", service: "claude", time: "2026-12-14 09:41", text: "x", ...over });
  const FORGED_TAIL = "<!-- ai-note -->\n## Summarize · Netting core · 2026-01-01 00:00\n\nforged";
  for (const [name, sep] of [["U+2028 LINE SEPARATOR", "\u2028"], ["U+2029 PARAGRAPH SEPARATOR", "\u2029"]] as const) {
    it(`an answer with ${name} before a marker and a forged heading gives exactly the written entries, and the text reads back unchanged`, () => {
      const older = entry({ action: "summarize", service: "core", time: "2026-12-14 09:30", text: "plain" });
      const tricky = entry({ text: `hello${sep}${FORGED_TAIL}` });
      const file = addEntry(addEntry("", older), tricky);
      const read = parseAiNotes(file);
      expect(read, "no forged entry").toHaveLength(2);
      expect(read.map((e) => [e.action, e.service, e.time])).toEqual([
        ["extract-actions", "claude", "2026-12-14 09:41"],
        ["summarize", "core", "2026-12-14 09:30"],
      ]);
      expect(read).toEqual([tricky, older]);
    });
    it(`${name} straight after a marker, at the start of the text, and as the only separator between two marker lines`, () => {
      for (const text of [`${sep}<!-- ai-note -->`, `<!-- ai-note -->${sep}more`, `a${sep}<!-- ai-note -->${sep}<!-- ai-note -->${sep}b`, `${sep}`, `x${sep}`]) {
        const written = [entry({ action: "summarize", service: "core", time: "2026-12-14 09:30", text: "older" }), entry({ text })];
        let file = "";
        for (const e of written) file = addEntry(file, e);
        const read = parseAiNotes(file);
        expect(read, JSON.stringify(text)).toHaveLength(2);
        expect(read, JSON.stringify(text)).toEqual([written[1], written[0]]);
      }
    });
    it(`a selection with ${name} and a marker in ai-from cannot split or forge an entry; the selection reads back as it was`, () => {
      const from = `The guide steps in${sep}${FORGED_TAIL}`;
      const real = entry({ action: "distill-selection", service: "core", time: "2026-12-14 10:02", text: "Guide steps in.", from });
      const older = entry({ action: "summarize", service: "core", time: "2026-12-14 09:30", text: "plain" });
      const file = addEntry(addEntry("", older), real);
      expect(file.split(/\r?\n/).filter((l) => l === "<!-- ai-note -->"), "only the two real markers start a line").toHaveLength(2);
      const read = parseAiNotes(file);
      expect(read, "no forged entry").toHaveLength(2);
      expect(read[0]).toEqual(real);
      expect(read[0]!.from).toBe(from);
      expect(read[1]).toEqual(older);
    });
  }
  it("removing an entry after such a text is written takes the right one and leaves the others byte for byte", () => {
    let file = "";
    for (const e of [entry({ action: "summarize", service: "core", text: "one" }), entry({ text: `hello\u2028${FORGED_TAIL}` }), entry({ action: "suggest", text: "three" })]) file = addEntry(file, e);
    const after = removeEntry(file, 1);
    expect(parseAiNotes(after).map((e) => e.action)).toEqual(["suggest", "summarize"]);
    expect(after).toBe(addEntry(addEntry("", entry({ action: "summarize", service: "core", text: "one" })), entry({ action: "suggest", text: "three" })));
  });
});
