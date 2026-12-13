// Grant 2026-12-12: Save into Downloads, Save as through the save dialog, Copy a file onto the clipboard.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIPBOARD_FOLDER, createDownloads, fileClipboardCommand, numbered, type DownloadsDeps } from "./downloads";

let root: string;
let downloads: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "collide-dl-"));
  downloads = path.join(root, "Downloads");
  fs.mkdirSync(downloads);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const make = (o: Partial<DownloadsDeps> = {}) =>
  createDownloads({
    fs,
    path,
    downloads: () => downloads,
    temp: () => path.join(root, "tmp"),
    showSaveDialog: async () => ({ canceled: true }),
    putFile: async () => undefined,
    ...o,
  });

describe("downloads.save", () => {
  it("writes the file into Downloads as it is, text or bytes", () => {
    const d = make();
    expect(d.save("Pump notes.md", "# Pump notes")).toBe(path.join(downloads, "Pump notes.md"));
    expect(readFileSync(path.join(downloads, "Pump notes.md"), "utf8")).toBe("# Pump notes");
    d.save("pump.pdf", new Uint8Array([0x25, 0x50]));
    expect([...readFileSync(path.join(downloads, "pump.pdf"))]).toEqual([0x25, 0x50]);
  });

  it("Save again overwrites the file it wrote", () => {
    const d = make();
    d.save("a.md", "one");
    expect(d.save("a.md", "two")).toBe(path.join(downloads, "a.md"));
    expect(readFileSync(path.join(downloads, "a.md"), "utf8")).toBe("two");
  });

  it("never replaces a file it did not write: the next free name", () => {
    writeFileSync(path.join(downloads, "pump.pdf"), "theirs");
    writeFileSync(path.join(downloads, "pump-2.pdf"), "theirs too");
    const d = make();
    expect(d.save("pump.pdf", "mine")).toBe(path.join(downloads, "pump-3.pdf"));
    expect(readFileSync(path.join(downloads, "pump.pdf"), "utf8")).toBe("theirs");
  });

  it("refuses a path, an empty name or no data", () => {
    const d = make();
    expect(() => d.save("../x.md", "a")).toThrow(/not a file name/);
    expect(() => d.save("", "a")).toThrow(/not a file name/);
    expect(() => d.save("a.md", 42)).toThrow(/no file/);
    expect(existsSync(path.join(root, "x.md"))).toBe(false);
  });

  it("numbers before the extension", () => {
    expect(numbered("notes.md", 2)).toBe("notes-2.md");
    expect(numbered("snip", 3)).toBe("snip-3");
  });
});

describe("downloads.saveAs", () => {
  it("opens the dialog in Downloads at the name and writes where it says, adding the extension", async () => {
    const showSaveDialog = vi.fn(async () => ({ canceled: false, filePath: path.join(root, "Line 3") }));
    const d = make({ showSaveDialog });
    await expect(d.saveAs("Untitled.md", "# x")).resolves.toBe(path.join(root, "Line 3.md"));
    expect(showSaveDialog).toHaveBeenCalledWith({ title: "Save as", defaultPath: path.join(downloads, "Untitled.md"), filters: [{ name: "MD", extensions: ["md"] }] });
    expect(readFileSync(path.join(root, "Line 3.md"), "utf8")).toBe("# x");
  });

  it("cancelled: null, nothing written", async () => {
    await expect(make().saveAs("a.md", "x")).resolves.toBeNull();
    expect(existsSync(path.join(downloads, "a.md"))).toBe(false);
  });
});

describe("downloads.copyFile", () => {
  it("writes the file in Collide's temp folder and puts that file on the clipboard", async () => {
    const putFile = vi.fn(async () => undefined);
    const file = await make({ putFile }).copyFile("pump.pdf", new Uint8Array([1, 2]));
    expect(file).toBe(path.join(root, "tmp", CLIPBOARD_FOLDER, "pump.pdf"));
    expect(putFile).toHaveBeenCalledWith(file);
    expect([...readFileSync(file)]).toEqual([1, 2]);
  });

  it("a clipboard failure says what to do", async () => {
    const d = make({ putFile: async () => Promise.reject(new Error("busy")) });
    await expect(d.copyFile("a.md", "x")).rejects.toThrow(/clipboard \(busy\).*Save/);
  });
});

describe("fileClipboardCommand", () => {
  it("Windows: PowerShell Set-Clipboard, the path in the environment, not the script", () => {
    const c = fileClipboardCommand("win32", "C:\\T\\it's.md");
    expect(c?.command).toBe("powershell.exe");
    expect(c?.args.join(" ")).not.toContain("it's");
    expect(c?.env).toEqual({ COLLIDE_CLIPBOARD_FILE: "C:\\T\\it's.md" });
  });
  it("macOS: AppleScript with the path as an argument; Linux: none", () => {
    expect(fileClipboardCommand("darwin", "/t/a.md")?.args.slice(-1)[0]).toBe("/t/a.md");
    expect(fileClipboardCommand("linux", "/t/a.md")).toBeNull();
  });
});
