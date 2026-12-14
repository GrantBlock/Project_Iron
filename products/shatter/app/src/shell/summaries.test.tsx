// T6 (Hrongar): the captured reply, the summary list helpers and the read-only Markdown view.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown, markdownBlocks } from "./Markdown";
import { capturedReply, mergeSummaries } from "./summaries";

afterEach(cleanup);
const copy = (over: Record<string, unknown>) => ({ id: "c", type: "markdown", origin: "claude-app", text: "# x", createdAt: "2026-12-11T10:00:00.000Z", flagged: false, ...over });
const sum = (id: string, savedAt: string) => ({ id, sessionId: "s", name: id, source: "hook" as const, requestedAt: savedAt, savedAt, savedTo: `summaries/${id}.md`, size: 1 });

describe("T6 summaries helpers", () => {
  it("the captured reply is the newest Markdown copy from Claude, not flagged", () => {
    const list = [copy({ id: "a" }), copy({ id: "b", createdAt: "2026-12-11T11:00:00.000Z", origin: "claude-code" }), copy({ id: "c", createdAt: "2026-12-11T12:00:00.000Z", origin: "chatgpt-app" }), copy({ id: "d", createdAt: "2026-12-11T13:00:00.000Z", flagged: true }), copy({ id: "e", createdAt: "2026-12-11T14:00:00.000Z", type: "text" })];
    expect(capturedReply(list)?.id).toBe("b");
    expect(capturedReply([])).toBeNull();
  });

  it("mergeSummaries keeps one per id, oldest first, and drops bad ones", () => {
    const l = mergeSummaries([sum("b", "2026-12-11T11:00:00.000Z")], [sum("a", "2026-12-11T10:00:00.000Z"), sum("b", "2026-12-11T11:00:00.000Z"), { id: "bad" }]);
    expect(l.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("renders headings, lists, code and inline marks as elements, never HTML from the text", () => {
    expect(markdownBlocks("# T\n\n- a\n- b\n\n1. x\n\n```\ncode\n```\npara <b>x</b>").map((b) => b.kind)).toEqual(["h", "ul", "ol", "code", "p"]);
    render(<Markdown text={"# Title\n\n- **bold** and `code`\n\n<img src=x onerror=alert(1)>"} label="Summary text" />);
    const art = screen.getByRole("article", { name: "Summary text" });
    expect(art.querySelector("strong")?.textContent).toBe("bold");
    expect(art.querySelector("img")).toBeNull();
    expect(art.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});
