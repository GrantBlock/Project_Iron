// T4 (Hrongar): the renderer's clip helpers (clips.ts) and the Clipboard list.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Clip } from "../native/clip";
import { ClipList } from "./ClipList";
import { mergeClips, sessionClips, transfersOf, wantsFakeClips } from "./clips";

afterEach(cleanup);

const clip = (n: number, over: Partial<Clip> = {}): Clip => ({
  id: `c${n}`,
  sessionId: "a",
  type: "snip",
  origin: "collide",
  name: `m${n}`,
  sourcePC: "pc-2",
  createdAt: new Date(Date.UTC(2026, 11, 11, 9, 0, n)).toISOString(),
  scope: "communal",
  pullOnly: false,
  flagged: false,
  files: [{ name: "source.png", size: 1 }, { name: "annotations.json", size: 1 }],
  ...over,
});

describe("T4 renderer clips", () => {
  it("merges by id and drops what is not a Clip", () => {
    expect(mergeClips([clip(1)], [clip(1, { name: "other" }), clip(2), { id: "bad" }]).map((c) => c.name)).toEqual(["m1", "m2"]);
  });

  it("lists the session's clips newest first; transfers keep the last 20 from Collide", () => {
    const all = [...Array.from({ length: 22 }, (_, i) => clip(i + 1)), clip(30, { origin: "claude-app", type: "markdown" }), clip(31, { sessionId: "b" })];
    expect(sessionClips(all, "b").map((c) => c.id)).toEqual(["c31"]);
    expect(sessionClips(all, null)).toEqual([]);
    const t = transfersOf(all);
    expect(t).toHaveLength(20);
    expect(t[0]).toEqual({ id: "c31", kind: "snip", name: "m31", from: "pc-2", at: all[23].createdAt });
    expect(t.map((x) => x.id)).not.toContain("c30");
  });

  it("the test door is for dev browser builds with ?fake only", () => {
    expect(wantsFakeClips("?fake", true, undefined)).toBe(true);
    expect(wantsFakeClips("?fake", false, undefined)).toBe(false);
    expect(wantsFakeClips("?fake", true, {})).toBe(false);
    expect(wantsFakeClips("", true, undefined)).toBe(false);
  });

  it("each row shows the name, the origin label and the source PC", () => {
    render(<ClipList clips={[clip(1, { name: "review.md", type: "markdown", sourcePC: "pc-3", pullOnly: true })]} />);
    const row = screen.getByRole("list", { name: "Clipboard" }).querySelector("li")!;
    expect(row.textContent).toContain("review.md");
    expect(row.textContent).toContain("Collide");
    expect(row.textContent).toContain("pc-3");
    expect(row.textContent).toContain("pull only");
  });
});
