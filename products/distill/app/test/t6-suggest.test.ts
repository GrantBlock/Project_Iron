// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createLinkIndex } from "../src/index/links";
import { completeLink } from "../src/index/suggest";
import { VAULT } from "./t6-fixtures";

// T6 acceptance (Lydia, before the code): what `[[` offers and what picking an entry inserts. The editor shows the entries in a
// list (e2e/t6-links.spec.ts); this is the pure part. `completeLink(index, typed, from)`: `typed` = the text after `[[` up to
// the cursor. The text to insert between the brackets is `insert`. Contract: test/T6-CONTRACT.md "src/index/suggest.ts".

const idx = createLinkIndex({ ...VAULT, "Drive guide.md": "---\ntitle: Drive sizing guide\n---\n# VFD sizing\n" });
const from = "Index.md";
const inserts = (typed: string, f = from) => completeLink(idx, typed, f).map((s) => s.insert);

describe("notes by file name", () => {
  it("every note is offered for an empty query, by file name, once", () => {
    const all = completeLink(idx, "", from).filter((s) => s.kind === "note");
    expect(all).toHaveLength(idx.notes().length);
    expect(new Set(all.map((s) => s.path)).size).toBe(all.length);
  });
  it("a query matches anywhere in the name, ignoring case; the entry inserts the file name", () => {
    expect(inserts("line 3")).toContain("Line 3 guides");
    expect(inserts("guides")).toContain("Line 3 guides");
    expect(completeLink(idx, "pump skid n", from).find((s) => s.kind === "note")).toMatchObject({ label: "Pump skid notes", insert: "Pump skid notes", path: "Projects/Pump skid notes.md" });
  });
  it("names that start with the query come before names that only contain it", () => {
    const names = completeLink(idx, "old", from).filter((s) => s.kind === "note").map((s) => s.label);
    expect(names[0]).toBe("Old plan");
    const l = completeLink(idx, "plan", from).filter((s) => s.kind === "note").map((s) => s.label);
    expect(l).toContain("Old plan");
  });
  it("two notes with one name: both are offered, each with the shortest path that tells them apart, and the folder in `detail`", () => {
    const m = completeLink(idx, "Meeting", from).filter((s) => s.kind === "note");
    expect(m.map((s) => s.insert).sort()).toEqual(["Archive/Meeting", "Projects/Meeting"]);
    expect(m.find((s) => s.insert === "Archive/Meeting")!.detail).toContain("Archive");
    expect(m.find((s) => s.insert === "Projects/Meeting")!.detail).toContain("Projects");
    expect(m.every((s) => s.label === "Meeting")).toBe(true);
  });
  it("a note at the root that shares its name with a note in a folder inserts /Name", () => {
    const x = createLinkIndex({ "Twin.md": "# Twin\n", "Sub/Twin.md": "# Twin\n" });
    expect(completeLink(x, "Twin", "Other.md").map((s) => s.insert).sort()).toEqual(["/Twin", "Sub/Twin"]);
  });
});

describe("aliases and titles", () => {
  it("an alias is offered and inserts [[File name|alias]]; `detail` says which note it is", () => {
    const e = completeLink(idx, "CR r", from);
    const a = e.find((s) => s.kind === "alias")!;
    expect(a).toMatchObject({ kind: "alias", label: "CR retrofit", insert: "Conveyor retrofit|CR retrofit", path: "Projects/Conveyor retrofit.md" });
    expect(a.detail).toContain("Conveyor retrofit");
    expect(inserts("PSK")).toContain("Pump skid notes|PSK");
    expect(inserts("psk")).toContain("Pump skid notes|PSK");
  });
  it("an alias that equals the note's own file name is not offered twice; one that equals another note's name still is", () => {
    const e = completeLink(idx, "Pump skid", from);
    expect(e.filter((s) => s.path === "Pump skid.md").map((s) => s.kind)).toEqual(["note"]);
    expect(e.map((s) => s.insert)).toEqual(expect.arrayContaining(["Pump skid notes", "Pump skid", "Pump skid notes|Pump skid"]));
  });
  it("a title that is not the file name is offered like an alias", () => {
    const t = completeLink(idx, "sizing guide", from).find((s) => s.path === "Drive guide.md")!;
    expect(t).toMatchObject({ kind: "title", label: "Drive sizing guide", insert: "Drive guide|Drive sizing guide" });
    expect(t.detail).toContain("Drive guide");
  });
  it("within one group a name comes before a title before an alias", () => {
    const kinds = completeLink(idx, "retrofit", from).map((s) => s.kind);
    expect(kinds.indexOf("note")).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf("note")).toBeLessThan(kinds.indexOf("alias"));
  });
});

describe("headings after #", () => {
  it("[[Note# lists that note's headings, in file order, and inserts Note#Heading", () => {
    const h = completeLink(idx, "Pump skid notes#", from);
    expect(h.map((s) => s.label)).toEqual(["Pump skid notes", "Spacing rules", "Wiring plan", "Sub wiring"]);
    expect(h.map((s) => s.insert)).toEqual(["Pump skid notes#Pump skid notes", "Pump skid notes#Spacing rules", "Pump skid notes#Wiring plan", "Pump skid notes#Sub wiring"]);
    expect(h.every((s) => s.kind === "heading")).toBe(true);
  });
  it("the text after # filters (substring, ignoring case)", () => {
    expect(inserts("Pump skid notes#spac")).toEqual(["Pump skid notes#Spacing rules"]);
    expect(inserts("Pump skid notes#WIRING")).toEqual(["Pump skid notes#Wiring plan", "Pump skid notes#Sub wiring"]);
  });
  it("the note part is kept as typed, so an alias or a folder path works", () => {
    expect(inserts("PSK#wir")).toEqual(["PSK#Wiring plan", "PSK#Sub wiring"]);
    expect(inserts("Projects/Meeting#")).toEqual(["Projects/Meeting#Meeting", "Projects/Meeting#Agenda"]);
  });
  it("[[# is the linking note's own headings; an unknown note has none", () => {
    expect(inserts("#spac", "Projects/Pump skid notes.md")).toEqual(["#Spacing rules"]);
    expect(inserts("Nope#")).toEqual([]);
  });
});

describe("nothing to offer", () => {
  it("after | the user is typing the label: no entries", () => {
    expect(completeLink(idx, "Pump skid notes|", from)).toEqual([]);
    expect(completeLink(idx, "PSK|my", from)).toEqual([]);
  });
  it("a query nothing matches", () => {
    expect(completeLink(idx, "zzzz", from)).toEqual([]);
  });
});
