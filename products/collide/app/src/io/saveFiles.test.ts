// Grant 2026-12-12: an untitled file is named after its first heading or words; Save goes to Downloads; Copy puts
// the file on the clipboard; Save as resolves with the name chosen (the tab takes it).
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyFileToClipboard, isUntitled, saveToDownloads, saveWithDialog, textFileName, titleFromText } from "./saveAs";

describe("the name of an untitled file", () => {
  it("only New file's names are untitled", () => {
    expect(isUntitled("Untitled.md")).toBe(true);
    expect(isUntitled("Untitled 3.md")).toBe(true);
    expect(isUntitled("Untitled")).toBe(true);
    expect(isUntitled("Untitled notes.md")).toBe(false);
    expect(isUntitled("Pump notes.md")).toBe(false);
  });

  it("takes the first heading, without its marks", () => {
    expect(titleFromText("Some intro words\n\n## Pump **skid** review\n\nbody")).toBe("Pump skid review");
    expect(titleFromText("# [Line 3](http://x) layout: rev/2?")).toBe("Line 3 layout rev 2");
  });

  it("with no heading, takes the first words (at most 8)", () => {
    expect(titleFromText("\n\n- one two three four five six seven eight nine ten")).toBe("one two three four five six seven eight");
    expect(titleFromText("   \n***\n")).toBe("");
  });

  it("is cut at 60 characters on a word", () => {
    const t = titleFromText(`# ${"Supercalifragilistic ".repeat(3)}expialidocious`);
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t.endsWith(" ")).toBe(false);
  });

  it("an untitled file takes its title; a named file keeps its name; no words keeps Untitled", () => {
    expect(textFileName("Untitled.md", "# Pump notes\nx")).toBe("Pump notes.md");
    expect(textFileName("Untitled 2.md", "hello there")).toBe("hello there.md");
    expect(textFileName("Line 3.md", "# Pump notes")).toBe("Line 3.md");
    expect(textFileName("Untitled.md", "")).toBe("Untitled.md");
  });
});

describe("Save, Save as and Copy in the desktop app", () => {
  afterEach(() => {
    delete (window as { collide?: unknown }).collide;
  });
  const bridge = (o: Record<string, unknown>) => ((window as unknown as { collide: unknown }).collide = { downloads: o });

  it("Save writes into Downloads and names the file written", async () => {
    const save = vi.fn(async () => "C:\\Users\\a\\Downloads\\Pump notes-2.md");
    bridge({ save });
    await expect(saveToDownloads("# Pump notes", "Pump notes.md", "text/markdown")).resolves.toEqual({ name: "Pump notes-2.md", where: "Pump notes-2.md · Downloads" });
    expect(save).toHaveBeenCalledWith("Pump notes.md", "# Pump notes");
  });

  it("Save as resolves with the name chosen, or null when cancelled", async () => {
    bridge({ saveAs: vi.fn(async () => "/home/a/Documents/Line 3.md") });
    await expect(saveWithDialog("x", "Untitled.md", "text/markdown")).resolves.toEqual({ name: "Line 3.md", where: "/home/a/Documents/Line 3.md" });
    bridge({ saveAs: vi.fn(async () => null) });
    await expect(saveWithDialog("x", "Untitled.md", "text/markdown")).resolves.toBeNull();
  });

  it("Copy puts the file itself on the clipboard", async () => {
    const copyFile = vi.fn(async () => "/tmp/Collide-clipboard/pump.pdf");
    bridge({ copyFile });
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
    await expect(copyFileToClipboard(pdf, "pump.pdf")).resolves.toBe("file");
    expect(copyFile).toHaveBeenCalledWith("pump.pdf", pdf);
  });
});

describe("Copy in a browser", () => {
  it("a text file goes on as its text; a PDF is refused with what to do", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await expect(copyFileToClipboard("# Pump notes", "Pump notes.md")).resolves.toBe("text");
    expect(writeText).toHaveBeenCalledWith("# Pump notes");
    await expect(copyFileToClipboard(new Uint8Array([1]), "pump.pdf")).rejects.toThrow(/desktop app/);
  });
});
