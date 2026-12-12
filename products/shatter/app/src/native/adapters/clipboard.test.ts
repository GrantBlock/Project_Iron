// @vitest-environment node
// T5 (Hrongar): the clipboard adapters with fakes (the Windows parts are checked on Grant's PCs, TESTER-NOTES).
import { describe, expect, it } from "vitest";
import { PRIVATE_FORMAT, createClipboardReader, createForegroundWatcher, createPrivacyCheck, decodeFileNameW, parseForegroundLine, type ChildLike, type ElectronClipboardLike } from "./clipboard";

const utf16 = (s: string) => new Uint8Array(Buffer.from(`${s}\0`, "utf16le"));
function fakeClipboard(over: Partial<ElectronClipboardLike> & { formats?: string[] } = {}): ElectronClipboardLike {
  return {
    readText: () => "",
    readHTML: () => "",
    readImage: () => ({ isEmpty: () => true, toPNG: () => new Uint8Array() }),
    availableFormats: () => over.formats ?? [],
    readBuffer: () => new Uint8Array(),
    ...over,
  };
}

describe("T5 clipboard adapters", () => {
  it("decodes Explorer's FileNameW path", () => {
    expect(decodeFileNameW(utf16("C:\\Users\\Example\\drawing.dxf"))).toBe("C:\\Users\\Example\\drawing.dxf");
    expect(decodeFileNameW(new Uint8Array())).toBeNull();
    expect(decodeFileNameW(null)).toBeNull();
  });

  it("reads text, HTML only when offered, an image only when there are no files, and a copied file on Windows", () => {
    const png = new Uint8Array([0x89, 0x50]);
    const cb = fakeClipboard({ readText: () => "hi", readHTML: () => "<p>hi</p>", formats: ["text/plain", "text/html", "image/png"], readImage: () => ({ isEmpty: () => false, toPNG: () => png }) });
    expect(createClipboardReader({ clipboard: cb, platform: "linux", statSize: () => 1 }).read()).toEqual({ text: "hi", html: "<p>hi</p>", image: png, files: [] });
    const withFile = fakeClipboard({ formats: ["image/png"], readBuffer: (f) => (f === "FileNameW" ? utf16("C:\\a.dxf") : new Uint8Array()) });
    expect(createClipboardReader({ clipboard: withFile, platform: "win32", statSize: () => 52 }).read()).toEqual({ text: "", html: "", image: null, files: [{ path: "C:\\a.dxf", size: 52 }] });
    // A folder or a missing file (no size) is not kept.
    expect(createClipboardReader({ clipboard: withFile, platform: "win32", statSize: () => null }).read().files).toEqual([]);
  });

  it("a clip is private only on Windows with the exclude format", () => {
    expect(createPrivacyCheck({ clipboard: fakeClipboard({ formats: [PRIVATE_FORMAT] }), platform: "win32" }).isPrivate()).toBe(true);
    expect(createPrivacyCheck({ clipboard: fakeClipboard({ has: (f) => f === PRIVATE_FORMAT }), platform: "win32" }).isPrivate()).toBe(true);
    expect(createPrivacyCheck({ clipboard: fakeClipboard({ formats: [PRIVATE_FORMAT] }), platform: "linux" }).isPrivate()).toBe(false);
    expect(createPrivacyCheck({ clipboard: fakeClipboard(), platform: "win32" }).isPrivate()).toBe(false);
  });

  it("the foreground watcher reads the PowerShell loop's JSON lines (Windows only)", () => {
    const listeners: ((c: string) => void)[] = [];
    let killed = false;
    let spawned: string[] = [];
    const child: ChildLike = { stdout: { on: (_e, fn) => listeners.push(fn as (c: string) => void) }, on: () => undefined, kill: () => (killed = true) };
    const w = createForegroundWatcher({ spawn: (cmd, args) => ((spawned = [cmd, ...args]), child), platform: "win32" });
    expect(spawned[0]).toBe("powershell.exe");
    expect(w.current()).toBeNull();
    listeners[0]('{"name":"Claude","title":"Claude"}\r\n{"name":"Windows');
    expect(w.current()).toEqual({ name: "Claude", title: "Claude" });
    listeners[0]('Terminal","title":"Claude Code"}\n');
    expect(w.current()).toEqual({ name: "WindowsTerminal", title: "Claude Code" });
    w.stop();
    expect(killed).toBe(true);
    let called = false;
    expect(createForegroundWatcher({ spawn: () => ((called = true), child), platform: "linux" }).current()).toBeNull();
    expect(called).toBe(false);
    expect(parseForegroundLine("not json")).toBeNull();
  });
});
