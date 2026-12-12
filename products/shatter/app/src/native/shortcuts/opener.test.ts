// @vitest-environment node
// T7 acceptance (Lydia, written before the code): the openers (ticket: "each type has an opener").
//
// What the app must provide, module `src/native/shortcuts/opener.ts`:
//   openShortcut(shortcut: Shortcut, deps: {
//       platform: "win32" | "linux" | "darwin";
//       stat(path: string): Promise<{ isDirectory: boolean; isFile: boolean } | null>;   // null = does not exist
//       openPath(path: string): Promise<string>;                                          // Electron shell.openPath: "" = opened, else the error text
//   }): Promise<OpenResult>
//   OpenResult =
//     | { ok: true; opensIn: "viewing-area"; url: string }       web: the (checked) target; nothing is opened outside the app
//     | { ok: true; opensIn: "vnc-embedded"; target: string }    vnc: handed to T8's viewer; nothing is opened outside the app
//     | { ok: true; opensIn: "external"; path: string }          folder, app, claude-code: opened by deps.openPath(path), once
//     | { ok: false; error: string }                             never throws; `error` is a sentence for the user
//   Every type runs checkTarget (paths.ts) first; a refused target never reaches stat or openPath.
//   folder and claude-code: stat(path) must be a directory (null → error mentions "not found"; a file → "not a folder").
//   app: stat(path) must be a file (null → "not found"; a directory → "not a file"), except darwin ".app" (a directory).
//   openPath returning a non-empty string → { ok: false, error } containing that text. stat rejecting → { ok: false }.
//   Only the shortcut's own target is ever passed on: no shell, no arguments, no URL goes to openPath (web is never external).
import { describe, expect, it, vi } from "vitest";
import { openShortcut } from "./opener";
import type { Shortcut } from "../shortcut";

const sc = (type: Shortcut["type"], target: string): Shortcut => ({
  id: "s",
  label: "x",
  type,
  target,
  opensIn: type === "web" ? "viewing-area" : type === "vnc" ? "vnc-embedded" : "external",
});
function deps(over: Partial<{ platform: "win32" | "linux" | "darwin"; stat: unknown; openPath: unknown }> = {}) {
  const stat = vi.fn(async () => ({ isDirectory: true, isFile: false }));
  const openPath = vi.fn(async () => "");
  return { d: { platform: "linux" as const, stat, openPath, ...over } as never, stat, openPath };
}

describe("openers", () => {
  it("web opens in the viewing area and touches nothing outside the app", async () => {
    const { d, stat, openPath } = deps();
    expect(await openShortcut(sc("web", "http://pc-2:8080/hmi"), d)).toEqual({ ok: true, opensIn: "viewing-area", url: "http://pc-2:8080/hmi" });
    expect(stat).not.toHaveBeenCalled();
    expect(openPath).not.toHaveBeenCalled();
  });

  it("a web shortcut that is not http(s) is refused and never opened", async () => {
    const { d, openPath } = deps();
    const r = await openShortcut(sc("web", "file:///etc/passwd"), d);
    expect(r.ok).toBe(false);
    expect(openPath).not.toHaveBeenCalled();
  });

  it("vnc is handed to the embedded viewer", async () => {
    const { d, openPath } = deps();
    expect(await openShortcut(sc("vnc", "pc-3:5900"), d)).toEqual({ ok: true, opensIn: "vnc-embedded", target: "pc-3:5900" });
    expect(openPath).not.toHaveBeenCalled();
  });

  it("folder and claude-code open through openPath once, after a directory check", async () => {
    for (const type of ["folder", "claude-code"] as const) {
      const { d, stat, openPath } = deps();
      expect(await openShortcut(sc(type, "/home/grant/proj"), d)).toEqual({ ok: true, opensIn: "external", path: "/home/grant/proj" });
      expect(stat).toHaveBeenCalledWith("/home/grant/proj");
      expect(openPath).toHaveBeenCalledTimes(1);
      expect(openPath).toHaveBeenCalledWith("/home/grant/proj");
    }
  });

  it("a folder that is missing or is a file is not opened", async () => {
    const missing = deps({ stat: vi.fn(async () => null) });
    const r1 = await openShortcut(sc("folder", "/nope"), missing.d);
    expect(r1.ok === false && /not found/i.test(r1.error)).toBe(true);
    expect(missing.openPath).not.toHaveBeenCalled();
    const file = deps({ stat: vi.fn(async () => ({ isDirectory: false, isFile: true })) });
    const r2 = await openShortcut(sc("claude-code", "/etc/hosts"), file.d);
    expect(r2.ok === false && /not a folder/i.test(r2.error)).toBe(true);
    expect(file.openPath).not.toHaveBeenCalled();
  });

  it("an app must be a file; a refused path never reaches stat or openPath", async () => {
    const f = deps({ platform: "win32", stat: vi.fn(async () => ({ isDirectory: false, isFile: true })) });
    expect(await openShortcut(sc("app", "C:\\Vendor\\Hmi.exe"), f.d)).toEqual({ ok: true, opensIn: "external", path: "C:\\Vendor\\Hmi.exe" });
    const dir = deps({ platform: "win32" });
    const r = await openShortcut(sc("app", "C:\\Vendor\\Hmi.exe"), dir.d);
    expect(r.ok === false && /not a file/i.test(r.error)).toBe(true);
    expect(dir.openPath).not.toHaveBeenCalled();
    const bad = deps({ platform: "win32" });
    for (const target of ["C:\\a\\run.bat", "run.exe", "C:\\a\\..\\b.exe"]) expect((await openShortcut(sc("app", target), bad.d)).ok, target).toBe(false);
    expect(bad.stat).not.toHaveBeenCalled();
    expect(bad.openPath).not.toHaveBeenCalled();
  });

  it("a macOS .app bundle (a directory) is accepted", async () => {
    const { d, openPath } = deps({ platform: "darwin" });
    expect((await openShortcut(sc("app", "/Applications/Hmi.app"), d)).ok).toBe(true);
    expect(openPath).toHaveBeenCalledWith("/Applications/Hmi.app");
  });

  it("openPath's error text and a throwing stat become { ok: false }, never an exception", async () => {
    const failing = deps({ openPath: vi.fn(async () => "Failed to open path") });
    const r = await openShortcut(sc("folder", "/home/grant/proj"), failing.d);
    expect(r.ok === false && r.error.includes("Failed to open path")).toBe(true);
    const throwing = deps({ stat: vi.fn(async () => { throw new Error("EACCES"); }) });
    await expect(openShortcut(sc("folder", "/home/grant/proj"), throwing.d)).resolves.toMatchObject({ ok: false });
  });
});
