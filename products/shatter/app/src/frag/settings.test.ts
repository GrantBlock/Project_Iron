// @vitest-environment node
// S6 acceptance (Lydia, written before the code): Settings → Frag in the main process. Contract: products/shatter/tickets/S6-CONTRACT.md section 2.
//
// src/frag/settings.ts (new) exports
//   FRAG_SETTINGS_FILE = "frag.json"                   in the user-data folder, beside settings.json; never in a session folder
//   interface FragSettings { nettingHost: string; claudePath: string }
//   checkNettingHost(raw: unknown): { ok: true; value: string } | { ok: false; error: string }
//   checkClaudePath(raw: unknown):  { ok: true; value: string } | { ok: false; error: string }
//   createFragSettings({ fs, path, userData }): { read(): FragSettings; save(v: unknown): FragSettings }
// read() reads the file on EVERY call and never throws; save() validates both fields first, writes nothing when either is bad (throws an Error whose
// message names the field), and returns what it stored. Placeholders only: this repository is public.
import { posix as posixPath } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createFragEngine } from "./main";
import { checkClaudePath, checkNettingHost, createFragSettings, FRAG_SETTINGS_FILE } from "./settings";

function memFs(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const dirs: string[] = [];
  return {
    files,
    dirs,
    fs: {
      readFileSync: (p: string) => {
        const v = files.get(p);
        if (v === undefined) throw Object.assign(new Error(`ENOENT ${p}`), { code: "ENOENT" });
        return v;
      },
      writeFileSync: (p: string, data: string) => void files.set(p, data),
      mkdirSync: (p: string) => void dirs.push(p),
    },
  };
}
const path = { join: (...p: string[]) => p.join("/") };
const FILE = `/ud/${FRAG_SETTINGS_FILE}`;
function store(initial: Record<string, string> = {}) {
  const m = memFs(initial);
  return { ...m, s: createFragSettings({ fs: m.fs, path, userData: () => "/ud" }) };
}
const EMPTY = { nettingHost: "", claudePath: "" };

describe("S6 frag.json", () => {
  it("is named frag.json in the user-data folder", () => {
    expect(FRAG_SETTINGS_FILE).toBe("frag.json");
    const { s, files } = store();
    s.save({ nettingHost: "192.0.2.10:3700", claudePath: "" });
    expect([...files.keys()]).toEqual([FILE]);
  });

  it("read: no file, bad JSON, a non-object or empty content all give empty settings, and it never throws", () => {
    for (const content of [undefined, "", "{not json", "[]", "null", "7", '"text"']) {
      const { s } = store(content === undefined ? {} : { [FILE]: content });
      expect(s.read()).toEqual(EMPTY);
    }
  });

  it("read: takes the two strings, trimmed; a field of another type is empty; other keys are ignored", () => {
    const { s } = store({ [FILE]: JSON.stringify({ nettingHost: "  192.0.2.10:3700 ", claudePath: 5, extra: "x" }) });
    expect(s.read()).toEqual({ nettingHost: "192.0.2.10:3700", claudePath: "" });
  });

  it("read: a stored Netting host that is not valid (a hand edit) reads as empty, so credentials never reach a request (A)", () => {
    const { s } = store({ [FILE]: JSON.stringify({ nettingHost: "http://user:pw@192.0.2.10", claudePath: "/opt/claude" }) });
    expect(s.read()).toEqual({ nettingHost: "", claudePath: "/opt/claude" });
  });

  it("read looks at the file on every call (a change on disk, even by hand, shows at once)", () => {
    const { s, files } = store();
    expect(s.read()).toEqual(EMPTY);
    files.set(FILE, JSON.stringify({ nettingHost: "192.0.2.10", claudePath: "" }));
    expect(s.read().nettingHost).toBe("192.0.2.10");
    files.set(FILE, "garbage");
    expect(s.read()).toEqual(EMPTY);
  });

  it("save: trims both values, stores them in frag.json (two keys, nothing else), makes the folder, and returns them", () => {
    const { s, files, dirs } = store();
    const saved = s.save({ nettingHost: "  192.0.2.10:3700  ", claudePath: "  C:\\Program Files\\Claude\\claude.exe " });
    expect(saved).toEqual({ nettingHost: "192.0.2.10:3700", claudePath: "C:\\Program Files\\Claude\\claude.exe" });
    expect(JSON.parse(files.get(FILE)!)).toEqual(saved);
    expect(dirs).toContain("/ud");
    expect(s.read()).toEqual(saved);
  });

  it("save: empty values are allowed and clear the setting", () => {
    const { s } = store({ [FILE]: JSON.stringify({ nettingHost: "192.0.2.10", claudePath: "/opt/claude" }) });
    expect(s.save({ nettingHost: "", claudePath: "   " })).toEqual(EMPTY);
    expect(s.read()).toEqual(EMPTY);
  });

  it("save: a bad value saves nothing at all, not even the good field, and the message names the field", () => {
    const before = JSON.stringify({ nettingHost: "192.0.2.10", claudePath: "/opt/claude" });
    const { s, files } = store({ [FILE]: before });
    expect(() => s.save({ nettingHost: "http://user:pw@192.0.2.10", claudePath: "/new/claude" })).toThrow(/Netting host/);
    expect(() => s.save({ nettingHost: "192.0.2.11", claudePath: "bad\npath" })).toThrow(/Claude Code path/);
    expect(files.get(FILE)).toBe(before);
  });

  it("save: anything that is not an object with two strings is refused", () => {
    const { s } = store();
    for (const bad of [null, undefined, 7, "x", [], { nettingHost: 1, claudePath: "" }, { nettingHost: "", claudePath: null }, { nettingHost: "" }]) {
      expect(() => s.save(bad)).toThrow();
    }
  });
});

describe("S6 Netting host: host[:port] or an http(s) URL, no credentials", () => {
  it.each([
    ["192.0.2.10", "192.0.2.10"],
    ["192.0.2.10:3700", "192.0.2.10:3700"],
    ["netting.example.test", "netting.example.test"],
    ["netting.example.test:8080", "netting.example.test:8080"],
    ["localhost:3700", "localhost:3700"],
    ["http://192.0.2.10:3700", "http://192.0.2.10:3700"],
    ["https://netting.example.test", "https://netting.example.test"],
    ["HTTPS://netting.example.test:8443", "HTTPS://netting.example.test:8443"],
    ["  netting.example.test:8080  ", "netting.example.test:8080"],
    ["https://netting.example.test/", "https://netting.example.test"],
    ["", ""],
    ["   ", ""],
  ])("accepts %j as %j", (raw, value) => {
    expect(checkNettingHost(raw)).toEqual({ ok: true, value });
  });

  it.each([
    "user:pw@192.0.2.10",
    "user@192.0.2.10:3700",
    "http://user:pw@192.0.2.10:3700",
    "https://user@netting.example.test",
    "ftp://netting.example.test",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "192.0.2.10:0",
    "192.0.2.10:70000",
    "192.0.2.10:abc",
    "192.0.2.10:",
    "net ting",
    "http://",
    "netting.example.test/v1",
    "http://netting.example.test/v1/health",
    "netting.example.test?x=1",
    "http://netting.example.test#frag",
    "netting.example.test\nother",
  ])("refuses %j with a message about the Netting host", (raw) => {
    const r = checkNettingHost(raw);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(/Netting host/);
  });

  it("refuses a value that is not a string", () => {
    for (const bad of [null, undefined, 5, {}, []]) expect(checkNettingHost(bad).ok).toBe(false);
  });

  it("the message for credentials never repeats the password", () => {
    const r = checkNettingHost("http://user:hunter2@192.0.2.10") as { ok: false; error: string };
    expect(r.error).not.toContain("hunter2");
  });
});

describe("S6 Claude Code path", () => {
  it("accepts empty (claude on PATH), a bare name, a path with spaces; trims", () => {
    expect(checkClaudePath("")).toEqual({ ok: true, value: "" });
    expect(checkClaudePath("claude")).toEqual({ ok: true, value: "claude" });
    expect(checkClaudePath("  C:\\Program Files\\Claude\\claude.exe ")).toEqual({ ok: true, value: "C:\\Program Files\\Claude\\claude.exe" });
    expect(checkClaudePath("/opt/tools/claude")).toEqual({ ok: true, value: "/opt/tools/claude" });
  });
  it("refuses control characters (new line, NUL), a value over 1024 characters, and a non-string", () => {
    for (const bad of ["a\nb", "a\rb", "a\0b", "x".repeat(1025), null, undefined, 5]) {
      const r = checkClaudePath(bad);
      expect(r.ok).toBe(false);
      expect((r as { error: string }).error).toMatch(/Claude Code path/);
    }
  });
});

// ---------- the engine gets them, read per call ----------
function child(code: number) {
  return {
    writeStdin: () => undefined,
    closeStdin: () => undefined,
    onStdout: () => undefined,
    onStderr: () => undefined,
    onExit: (cb: (c: number | null) => void) => void queueMicrotask(() => cb(code)),
    onError: () => undefined,
    kill: () => undefined,
  };
}
function engineOver(s: { read(): { nettingHost: string; claudePath: string } }, healthy: (url: string) => boolean = () => true) {
  const fetch = vi.fn(async (url: string) => ({ ok: healthy(url), status: healthy(url) ? 200 : 503, text: async () => "" }));
  const spawn = vi.fn<(command: string, args: string[]) => ReturnType<typeof child>>(() => child(0));
  const engine = createFragEngine({
    env: {},
    isPackaged: true,
    userData: () => "/ud",
    spawn,
    fetch,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    path: posixPath,
    settings: () => s.read(),
  });
  return { engine, fetch, spawn };
}

describe("S6 the engine gets the saved values on every call", () => {
  it("a saved Netting host is the one health-checked, and the route is netting; a later save is used by the next status() with no restart", async () => {
    const { s } = store();
    const { engine, fetch, spawn } = engineOver(s);
    s.save({ nettingHost: "192.0.2.10:3700", claudePath: "" });
    expect(await engine.status()).toMatchObject({ route: "netting" });
    expect(fetch.mock.calls[0][0]).toBe("http://192.0.2.10:3700/v1/health");
    s.save({ nettingHost: "https://netting.example.test", claudePath: "" });
    await engine.status();
    expect(fetch.mock.calls[fetch.mock.calls.length - 1][0]).toBe("https://netting.example.test/v1/health");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("a saved Claude Code path is the program the engine starts when Netting is not reachable", async () => {
    const { s } = store();
    const { engine, spawn } = engineOver(s, () => false);
    s.save({ nettingHost: "192.0.2.10:3700", claudePath: "/opt/tools/claude-custom" });
    expect(await engine.status()).toMatchObject({ route: "claude" });
    expect(spawn.mock.calls[0][0]).toBe("/opt/tools/claude-custom");
    expect(spawn.mock.calls[0][1]).toEqual(["auth", "status"]);
  });

  it("frag.json deleted or broken between two calls: the next call has no Netting host and asks for `claude` on PATH", async () => {
    const { s, files } = store();
    const { engine, fetch, spawn } = engineOver(s);
    s.save({ nettingHost: "192.0.2.10:3700", claudePath: "" });
    await engine.status();
    const fetched = fetch.mock.calls.length;
    files.set(FILE, "{broken");
    await engine.status();
    expect(fetch.mock.calls.length).toBe(fetched);
    expect(spawn.mock.calls[0][0]).toBe("claude");
  });
});
