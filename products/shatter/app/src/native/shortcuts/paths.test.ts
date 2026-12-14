// @vitest-environment node
// T7 acceptance (Lydia, written before the code): path and URL checks for shortcut targets ("path checks (A)").
//
// What the app must provide, module `src/native/shortcuts/paths.ts`:
//   checkTarget(type: ShortcutType, target: string, platform: "win32" | "linux" | "darwin"):
//       { ok: true; target: string } | { ok: false; reason: string }
//   Pure and synchronous (no file access; whether the path exists is the opener's check). `target` is trimmed first;
//   ok returns the trimmed target unchanged otherwise. `reason` is a short sentence for the user and names the rule.
//   Rules (all (A), the ticket says "path checks (A)"; Grant may change them):
//     web          http: or https: URL only, with a host, no user name or password in it; file:, javascript:, data:,
//                  ftp:, a bare host ("pc-2:8080") and a relative URL are refused (reason mentions "http").
//     vnc          `host` or `host:port`: host letters, digits, ".", "-", "_"; port 1–65535; no scheme, path or
//                  spaces (T8 adds nothing to the format).
//     folder, claude-code, app   an absolute path of the platform: win32 `C:\...` or `C:/...` (a UNC `\\server\share`
//                  too, for folder and claude-code only); linux and darwin start with "/". Refused (reason mentions
//                  "absolute" for a relative path): relative paths, an empty target, a NUL character, any ".."
//                  segment, `~`, and a `%VAR%` or `$VAR` environment reference (never expanded).
//     app          only what can be launched: win32 `.exe` or `.lnk` (not .bat, .cmd, .ps1, .vbs, .js, .msi, no UNC);
//                  darwin a `.app` folder path; linux any path. A shortcut never carries arguments: a target with a
//                  space and a "-" or "/" option after the extension (e.g. `C:\a\b.exe --x`) is refused because it
//                  does not end in an allowed extension.
import { describe, expect, it } from "vitest";
import { checkTarget } from "./paths";

const ok = (t: Parameters<typeof checkTarget>[0], target: string, p: Parameters<typeof checkTarget>[2]) => checkTarget(t, target, p);

describe("web targets", () => {
  it("accepts http and https URLs and trims", () => {
    expect(ok("web", " http://pc-2:8080/hmi?a=1 ", "linux")).toEqual({ ok: true, target: "http://pc-2:8080/hmi?a=1" });
    expect(ok("web", "https://example.com/", "win32")).toEqual({ ok: true, target: "https://example.com/" });
    expect(ok("web", "http://127.0.0.1:1420/", "linux").ok).toBe(true);
  });
  it("refuses other schemes, bare hosts, relative URLs and credentials in the URL", () => {
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,<b>x</b>", "ftp://pc-2/", "pc-2:8080", "/hmi", "http://", "http://user:pw@pc-2/", "", "   "]) {
      const r = ok("web", bad, "linux");
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    }
    const r = ok("web", "file:///etc/passwd", "linux");
    expect(r.ok === false && /http/i.test(r.reason)).toBe(true);
  });
});

describe("vnc targets", () => {
  it("accepts host and host:port", () => {
    expect(ok("vnc", "pc-3", "linux")).toEqual({ ok: true, target: "pc-3" });
    expect(ok("vnc", "100.64.0.3:5900", "win32")).toEqual({ ok: true, target: "100.64.0.3:5900" });
  });
  it("refuses a scheme, a path, spaces and a bad port", () => {
    for (const bad of ["vnc://pc-3", "pc-3/x", "pc 3", "pc-3:0", "pc-3:65536", "pc-3:abc", ":5900", ""]) expect(ok("vnc", bad, "linux").ok, bad).toBe(false);
  });
});

describe("folder and claude-code targets", () => {
  it("accepts absolute paths of the platform", () => {
    expect(ok("folder", "/home/grant/proj", "linux").ok).toBe(true);
    expect(ok("claude-code", "/Users/grant/proj", "darwin").ok).toBe(true);
    expect(ok("folder", "C:\\Users\\Grant\\Project", "win32").ok).toBe(true);
    expect(ok("claude-code", "D:/work/proj", "win32").ok).toBe(true);
  });
  it("refuses UNC, \\\\?\\ and \\\\.\\ paths for every shortcut type (NTLM leak)", () => {
    for (const type of ["folder", "claude-code", "app"] as const) {
      for (const bad of ["\\\\server\\share\\docs", "\\\\?\\C:\\Users\\Grant", "\\\\.\\C:\\Users\\Grant", "\\\\?\\UNC\\server\\share", "\\\\server\\share\\Hmi.exe"]) {
        expect(ok(type, bad, "win32").ok, `${type}: ${bad}`).toBe(false);
      }
    }
  });
  it("refuses relative paths, parent segments, ~, environment references, NUL and the wrong platform's form", () => {
    const bad: [string, "win32" | "linux"][] = [
      ["proj", "linux"],
      ["./proj", "linux"],
      ["/home/grant/../root", "linux"],
      ["~/proj", "linux"],
      ["$HOME/proj", "linux"],
      ["/home/gr\0ant", "linux"],
      ["", "linux"],
      ["C:\\Users\\..\\Windows", "win32"],
      ["%USERPROFILE%\\proj", "win32"],
      ["proj\\sub", "win32"],
      ["C:proj", "win32"],
      ["/home/grant", "win32"],
    ];
    for (const [t, p] of bad) {
      expect(ok("folder", t, p).ok, `${p}: ${JSON.stringify(t)}`).toBe(false);
    }
    const r = ok("folder", "proj", "linux");
    expect(r.ok === false && /absolute/i.test(r.reason)).toBe(true);
  });
});

describe("app targets", () => {
  it("accepts launchable files only", () => {
    expect(ok("app", "C:\\Program Files\\Vendor\\Hmi.exe", "win32").ok).toBe(true);
    expect(ok("app", "C:\\Users\\Grant\\Desktop\\Hmi.lnk", "win32").ok).toBe(true);
    expect(ok("app", "/Applications/Hmi.app", "darwin").ok).toBe(true);
    expect(ok("app", "/usr/bin/hmi", "linux").ok).toBe(true);
  });
  it("refuses scripts, installers, arguments, UNC and a non-.app path on macOS", () => {
    for (const bad of ["C:\\a\\run.bat", "C:\\a\\run.cmd", "C:\\a\\run.ps1", "C:\\a\\run.vbs", "C:\\a\\run.js", "C:\\a\\setup.msi", "C:\\a\\b.exe --x", "\\\\server\\share\\b.exe", "C:\\a\\folder"]) {
      expect(ok("app", bad, "win32").ok, bad).toBe(false);
    }
    expect(ok("app", "/Applications/Hmi", "darwin").ok).toBe(false);
    expect(ok("app", "hmi.exe", "win32").ok).toBe(false);
  });
});
