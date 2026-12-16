import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Clip } from "../native/clip";
import { ClipList } from "./ClipList";

// S2 acceptance (Lydia, written before the code): the "Open in Collide" row action on the Clipboard list. Contract: ../../../tickets/S2-CONTRACT.md section 4.

afterEach(cleanup);
let n = 0;
const clip = (over: Partial<Clip> & { files?: Clip["files"] }): Clip => {
  n += 1;
  return {
    id: `c${n}`,
    sessionId: "s1",
    type: "snip",
    origin: "collide",
    name: `item-${n}`,
    sourcePC: "pc-2",
    createdAt: new Date(Date.UTC(2026, 11, 16, 9, 0, n)).toISOString(),
    scope: "communal",
    pullOnly: false,
    flagged: false,
    files: [{ name: "source.png", size: 10 }],
    ...over,
  };
};
const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("S2 ClipList: Open in Collide", () => {
  it("a snip, a Markdown clip and a .collide file clip each have an `Open in Collide` button that calls onOpenCollide with the clip", () => {
    const snip = clip({ name: "snip-a" });
    const md = clip({ name: "md-a", type: "markdown", files: [{ name: "a.md", size: 5 }] });
    const pkg = clip({ name: "pkg-a", type: "file", files: [{ name: "a.collide", size: 5 }] });
    const onOpenCollide = vi.fn();
    render(<ClipList clips={[snip, md, pkg]} onOpen={vi.fn()} onOpenCollide={onOpenCollide} />);
    for (const [name, c] of [["snip-a", snip], ["md-a", md], ["pkg-a", pkg]] as const) {
      fireEvent.click(within(row(name)).getByRole("button", { name: "Open in Collide" }));
      expect(onOpenCollide).toHaveBeenLastCalledWith(c);
    }
    expect(onOpenCollide).toHaveBeenCalledTimes(3);
  });

  it("no button on clips Collide cannot open (text, image, other files, pull-only), and none without the prop", () => {
    const rows = [
      clip({ name: "text-a", type: "text", origin: "claude-app", files: [{ name: "a.txt", size: 1 }] }),
      clip({ name: "img-a", type: "image", origin: "other-app", files: [{ name: "a.png", size: 1 }] }),
      clip({ name: "file-a", type: "file", files: [{ name: "a.pdf", size: 1 }] }),
      clip({ name: "pull-a", type: "markdown", pullOnly: true, files: [{ name: "a.md", size: 1 }] }),
    ];
    render(<ClipList clips={rows} onOpen={vi.fn()} onOpenCollide={vi.fn()} />);
    expect(screen.queryAllByRole("button", { name: "Open in Collide" })).toHaveLength(0);
    cleanup();
    render(<ClipList clips={[clip({ name: "snip-b" })]} onOpen={vi.fn()} />);
    expect(screen.queryAllByRole("button", { name: "Open in Collide" })).toHaveLength(0);
  });

  it("T5's own `Open` button stays, unchanged", () => {
    const onOpen = vi.fn();
    const c = clip({ name: "snip-c" });
    render(<ClipList clips={[c]} onOpen={onOpen} onOpenCollide={vi.fn()} />);
    fireEvent.click(within(row("snip-c")).getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(c);
  });
});
