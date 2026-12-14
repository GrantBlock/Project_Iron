// @vitest-environment node
// T2 acceptance (Lydia, written before the code): session storage on the Shatter host (D19), with real temp folders.
//
// What the app must provide — module `src/native/host/storage.ts`:
//   createStorage(deps: { fs: typeof import("node:fs"); path: typeof import("node:path"); root: string; now?: () => number }): SessionStorage
//     root = the save location (the setting; default <home>/Shatter/sessions (A)); created on the first write; a
//     missing root lists as []. now() = epoch ms (default Date.now), used for lastActivity.
//   SessionStorage (all synchronous):
//     root: string                                   the absolute save location
//     list(): Session[]                              every readable session, newest lastActivity first; a folder with a
//                                                    bad or missing session.json is skipped (never throws for it)
//     get(id: string): Session | null                null for an unknown id (any string, also "../x")
//     getBySlug(slug: string): Session | null        null when the folder has no session.json; throws for an unsafe slug
//                                                    and for a bad session.json (the zod error, see parseSession)
//     create(input: { name: string; tags?: string[]; state?: SessionState; pinned?: boolean }): Session
//                                                    name trimmed, empty → throws; state "wip", pinned false, tags []
//                                                    by default; writes <root>/<slug>/session.json, shortcuts.json ([]),
//                                                    summaries/ and clips/ (empty folders)
//     update(id: string, patch: { name?: string; state?: SessionState; pinned?: boolean; tags?: string[] }): Session | null
//                                                    null for an unknown id; a bad value (e.g. state "done") throws;
//                                                    keeps id and slug (the folder never moves on rename (A));
//                                                    sets lastActivity to now()
//     remove(id: string): boolean                    deletes the session's folder; false for an unknown id
//     dirOf(id: string): string | null               absolute folder of the session
//     exportZip(id: string): Uint8Array | null       a zip (fflate) with the entries "<slug>/session.json",
//                                                    "<slug>/shortcuts.json", "<slug>/summaries/", "<slug>/clips/" and
//                                                    every file inside those two folders (a "<slug>/" folder entry
//                                                    may be there too)
//   Session (zod-checked, the SPEC data model): { id: string; name: string; slug: string; state: "wip" | "usable" |
//     "archived"; tags: string[]; pinned: boolean; lastActivity: string (ISO 8601); nodes, connections, shortcuts,
//     shatterFile ... as the SPEC "Data model" }. session.json holds exactly the Session object.
//   slugify(name: string): string                    lower case a-z 0-9 and "-", no leading/trailing "-"; "My Session!" →
//                                                    "my-session"; nothing left → "session". create() makes it unique
//                                                    in the root by adding "-2", "-3", ...
//   isSafeSlug(slug: string): boolean               false for "", ".", "..", anything with "/", "\\", ":" or "..",
//                                                    or outside [a-z0-9-]
//   resolveInside(root: string, ...parts: string[]): string  the resolved absolute path; throws an Error whose message
//                                                    mentions "save location" when it is not strictly inside root
//   parseSession(raw: string, file: string): Session  JSON.parse + zod; throws an Error whose message contains `file`
//                                                    (so "session.json") and, for a bad field, the field name; for bad
//                                                    JSON it says "JSON"
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { createStorage, isSafeSlug, parseSession, resolveInside, slugify } from "./storage";

const dirs: string[] = [];
const temp = () => {
  const d = fs.realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-storage-")));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A clock that moves one second per call. */
const clock = (start = Date.UTC(2026, 11, 11, 9, 0, 0)) => {
  let t = start;
  return () => (t += 1000);
};

const store = (root: string) => createStorage({ fs, path, root, now: clock() });
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8")) as unknown;

describe("session storage (D19)", () => {
  it("create writes <slug>/session.json, shortcuts.json, summaries/ and clips/", () => {
    const root = path.join(temp(), "sessions");
    const s = store(root);
    expect(s.list()).toEqual([]);
    const a = s.create({ name: "  My Session!  ", tags: ["work"] });
    expect(a).toMatchObject({ name: "My Session!", slug: "my-session", state: "wip", pinned: false, tags: ["work"] });
    expect(typeof a.id).toBe("string");
    expect(a.id.length).toBeGreaterThan(0);
    expect(new Date(a.lastActivity).toISOString()).toBe(a.lastActivity);
    const dir = path.join(root, "my-session");
    expect(s.dirOf(a.id)).toBe(dir);
    expect(readdirSync(dir).sort()).toEqual(["clips", "session.json", "shortcuts.json", "summaries"]);
    expect(statSync(path.join(dir, "clips")).isDirectory()).toBe(true);
    expect(statSync(path.join(dir, "summaries")).isDirectory()).toBe(true);
    expect(readdirSync(path.join(dir, "clips"))).toEqual([]);
    expect(readJson(path.join(dir, "shortcuts.json"))).toEqual([]);
    expect(readJson(path.join(dir, "session.json"))).toEqual(a);
  });

  it("round trip: create, get, list (newest first), update, delete", () => {
    const root = temp();
    const s = store(root);
    const a = s.create({ name: "Alpha" });
    const b = s.create({ name: "Beta", state: "usable", pinned: true });
    expect(s.get(a.id)).toEqual(a);
    expect(s.getBySlug("beta")).toEqual(b);
    expect(s.list().map((x) => x.id)).toEqual([b.id, a.id]);

    const renamed = s.update(a.id, { name: "Alpha 2", state: "archived", tags: ["x", "y"] });
    expect(renamed).toMatchObject({ id: a.id, slug: "alpha", name: "Alpha 2", state: "archived", tags: ["x", "y"], pinned: false });
    expect(Date.parse(renamed!.lastActivity)).toBeGreaterThan(Date.parse(b.lastActivity));
    expect(readJson(path.join(root, "alpha", "session.json"))).toEqual(renamed);
    expect(s.list().map((x) => x.id)).toEqual([a.id, b.id]);
    expect(s.update(a.id, { pinned: true })!.pinned).toBe(true);

    // A fresh storage on the same folder reads the same sessions back from disk.
    const again = createStorage({ fs, path, root });
    expect(again.list().map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect(again.get(a.id)).toMatchObject({ name: "Alpha 2", state: "archived", pinned: true });

    expect(s.remove(b.id)).toBe(true);
    expect(existsSync(path.join(root, "beta"))).toBe(false);
    expect(s.get(b.id)).toBeNull();
    expect(s.list().map((x) => x.id)).toEqual([a.id]);
    expect(s.remove(b.id)).toBe(false);
    expect(s.update(b.id, { name: "gone" })).toBeNull();
    expect(s.get("no-such-id")).toBeNull();
  });

  it("slugs: safe and unique; the folder never moves on rename", () => {
    const root = temp();
    const s = store(root);
    const a = s.create({ name: "Same name" });
    const b = s.create({ name: "Same name" });
    expect(a.slug).toBe("same-name");
    expect(b.slug).toBe("same-name-2");
    expect(s.create({ name: "!!!" }).slug).toBe("session");
    expect(slugify("My Session!")).toBe("my-session");
    expect(slugify("  --Ünïcode / path\\name..  ")).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    s.update(a.id, { name: "Other" });
    expect(s.dirOf(a.id)).toBe(path.join(root, "same-name"));
    expect(readdirSync(root).sort()).toEqual(["same-name", "same-name-2", "session"]);
  });

  it("bad input is refused", () => {
    const s = store(temp());
    expect(() => s.create({ name: "   " })).toThrow();
    const a = s.create({ name: "Ok" });
    expect(() => s.update(a.id, { state: "done" as never })).toThrow(/state/);
    expect(s.get(a.id)!.state).toBe("wip");
  });

  it("zod rejects a bad session.json with a clear error; list() skips it", () => {
    const root = temp();
    const s = store(root);
    const good = s.create({ name: "Good" });
    const wrongField = path.join(root, "wrong-field");
    mkdirSync(wrongField);
    writeFileSync(path.join(wrongField, "session.json"), JSON.stringify({ ...good, id: "other", slug: "wrong-field", state: "done" }), "utf8");
    const notJson = path.join(root, "not-json");
    mkdirSync(notJson);
    writeFileSync(path.join(notJson, "session.json"), "{not json", "utf8");
    mkdirSync(path.join(root, "no-file"));

    expect(() => s.getBySlug("wrong-field")).toThrow(/session\.json[\s\S]*state|state[\s\S]*session\.json/);
    expect(() => s.getBySlug("not-json")).toThrow(/session\.json/);
    expect(() => s.getBySlug("not-json")).toThrow(/JSON/);
    expect(s.getBySlug("no-file")).toBeNull();
    expect(s.list().map((x) => x.id)).toEqual([good.id]);

    const file = path.join(wrongField, "session.json");
    expect(() => parseSession(readFileSync(file, "utf8"), file)).toThrow(file);
    expect(() => parseSession(JSON.stringify({ name: "x" }), "session.json")).toThrow(/session\.json/);
    expect(parseSession(JSON.stringify(good), "session.json")).toEqual(good);
  });

  it("path traversal is refused", () => {
    const parent = temp();
    const root = path.join(parent, "sessions");
    const s = store(root);
    for (const bad of ["", ".", "..", "../x", "a/b", "a\\b", "a/../b", "c:", "..%2F", "A B"]) {
      expect(isSafeSlug(bad), bad).toBe(false);
      expect(() => s.getBySlug(bad), bad).toThrow();
    }
    for (const ok of ["a", "my-session", "session-2"]) expect(isSafeSlug(ok), ok).toBe(true);

    expect(resolveInside(root, "abc", "session.json")).toBe(path.join(root, "abc", "session.json"));
    for (const parts of [[".."], ["../x"], ["a", "..", "..", "x"], ["/etc/passwd"], [path.join(parent, "elsewhere")], ["."]]) {
      expect(() => resolveInside(root, ...parts), parts.join(",")).toThrow(/save location/i);
    }

    // An outside session.json is never read through an id or a name.
    writeFileSync(path.join(parent, "session.json"), "{}", "utf8");
    expect(s.get("../session.json")).toBeNull();
    expect(s.get("..")).toBeNull();
    const evil = s.create({ name: "../../evil" });
    expect(isSafeSlug(evil.slug)).toBe(true);
    expect(path.dirname(s.dirOf(evil.id)!)).toBe(root);
    expect(readdirSync(parent).sort()).toEqual(["session.json", "sessions"]);
  });

  it("export zip contains the four entries", () => {
    const root = temp();
    const s = store(root);
    const a = s.create({ name: "Zip me" });
    const files = unzipSync(s.exportZip(a.id)!);
    // A "zip-me/" folder entry of its own is allowed (fflate writes one).
    expect(Object.keys(files).filter((k) => k !== "zip-me/").sort()).toEqual(["zip-me/clips/", "zip-me/session.json", "zip-me/shortcuts.json", "zip-me/summaries/"]);
    expect(JSON.parse(strFromU8(files["zip-me/session.json"]))).toEqual(a);
    expect(JSON.parse(strFromU8(files["zip-me/shortcuts.json"]))).toEqual([]);

    writeFileSync(path.join(root, "zip-me", "summaries", "2026-12-11.md"), "# Summary\n", "utf8");
    writeFileSync(path.join(root, "zip-me", "clips", "c1.json"), '{"id":"c1"}', "utf8");
    const more = unzipSync(s.exportZip(a.id)!);
    expect(strFromU8(more["zip-me/summaries/2026-12-11.md"])).toBe("# Summary\n");
    expect(strFromU8(more["zip-me/clips/c1.json"])).toBe('{"id":"c1"}');
    expect(Object.keys(more).every((k) => k.startsWith("zip-me/"))).toBe(true);
    expect(s.exportZip("no-such-id")).toBeNull();
  });
});
