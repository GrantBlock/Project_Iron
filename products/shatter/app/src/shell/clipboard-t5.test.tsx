// T5 (Hrongar): the renderer's clip prefs (kept beside the Settings fields in shatter.settings), the Clipboard
// card's checks and the right sidebar's sections.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { checkClipDraft } from "./parts";
import { RightSidebar, type RightSidebarProps } from "./ClipList";
import { loadClipPrefs, saveClipPrefs, savePref } from "./prefs";

afterEach(cleanup);

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("T5 clip prefs", () => {
  it("defaults 10 and 250; saved beside the settings and kept when the settings are saved", () => {
    const s = memory();
    expect(loadClipPrefs(s)).toEqual({ clipCount: 10, storageLimitMB: 250 });
    saveClipPrefs({ clipCount: 5, storageLimitMB: 100 }, s);
    savePref("settings", { mode: "host", port: 3600, host: "", saveLocation: "" }, s);
    expect(JSON.parse(s.getItem("shatter.settings")!)).toEqual({ mode: "host", port: 3600, host: "", saveLocation: "", clipCount: 5, storageLimitMB: 100 });
    expect(loadClipPrefs(s)).toEqual({ clipCount: 5, storageLimitMB: 100 });
    s.setItem("shatter.settings", '{"clipCount":40,"storageLimitMB":"x"}');
    expect(loadClipPrefs(s)).toEqual({ clipCount: 10, storageLimitMB: 250 });
  });

  it("the card accepts a whole clip count 5–15 and a storage limit of at least 1 MB", () => {
    expect(checkClipDraft({ clipCount: "5", storageLimitMB: "100" }).value).toEqual({ clipCount: 5, storageLimitMB: 100 });
    expect(checkClipDraft({ clipCount: "16", storageLimitMB: "100" })).toMatchObject({ countOk: false, value: null });
    expect(checkClipDraft({ clipCount: "7.5", storageLimitMB: "100" }).countOk).toBe(false);
    expect(checkClipDraft({ clipCount: "10", storageLimitMB: "0" })).toMatchObject({ storageOk: false, value: null });
  });
});

describe("T5 right sidebar", () => {
  const props = (over: Partial<RightSidebarProps> = {}): RightSidebarProps => ({
    hasSession: true,
    clips: [],
    copies: [],
    clipboardCollapsed: false,
    copiesCollapsed: false,
    onToggleClipboard: () => undefined,
    onToggleCopies: () => undefined,
    onPin: () => undefined,
    onCopyLocal: () => undefined,
    pullOpen: false,
    onTogglePull: () => undefined,
    peers: [],
    peersLoading: false,
    onPull: () => undefined,
    ...over,
  });

  it("shows Clipboard then Copies, each with a toggle; a collapsed section hides its list", () => {
    let toggled = 0;
    const { rerender } = render(<RightSidebar {...props({ onToggleCopies: () => void (toggled += 1) })} />);
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Clipboard", "Copies"]);
    expect(screen.getByRole("list", { name: "Copies" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copies" }));
    expect(toggled).toBe(1);
    rerender(<RightSidebar {...props({ copiesCollapsed: true })} />);
    expect(screen.queryByRole("list", { name: "Copies" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copies" }).getAttribute("aria-expanded")).toBe("false");
  });
});
