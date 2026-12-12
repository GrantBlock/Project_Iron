// @vitest-environment node
// T7 acceptance (Lydia, written before the code): the shortcut model shared by the host (shortcuts.json), the
// renderer and the openers.
//
// What the app must provide, module `src/native/shortcut.ts` (no Node or Electron imports; the renderer uses it):
//   SHORTCUT_TYPES = ["web", "vnc", "claude-code", "folder", "app"]
//   type Shortcut = { id: string; label: string; type: ShortcutType; target: string; opensIn: "viewing-area" | "vnc-embedded" | "external" }
//   opensInFor(type): web → "viewing-area"; vnc → "vnc-embedded"; claude-code, folder, app → "external" (SPEC data model)
//   ShortcutSchema (zod, strict: unknown keys refused) and ShortcutsSchema = z.array(ShortcutSchema)
//   buildShortcut(input: { label; type; target }, id: string, platform?: NodeJS.Platform): Shortcut
//       label and target trimmed; label 1–80 chars after trimming; target checked by checkTarget (below, the same
//       rules) and stored as checkTarget returns it; opensIn from the type. Throws an Error naming the field
//       ("label" or "target") on a bad value.
//   primaryShortcut(list): Shortcut | null     (A) the primary shortcut, the one Resume opens, is the FIRST in the list
//       (list order never changes on edit); null for an empty list.
//   shortcutHealth(shortcut, nodes: { name: string; address: string; online: boolean }[]): "online" | "offline" | "unknown"
//       (improvement 14, shortcut health check). Only web and vnc shortcuts are checked: the host part of the target
//       (web: URL hostname; vnc: the part before ":port"), compared case-insensitively with a node's name or address
//       (T3 vpn.nodes). A matching node → its online flag; no match, no nodes, or any other type → "unknown".
import { describe, expect, it } from "vitest";
import { ShortcutSchema, ShortcutsSchema, buildShortcut, opensInFor, primaryShortcut, shortcutHealth, SHORTCUT_TYPES, type Shortcut } from "../shortcut";

const NODES = [
  { name: "pc-1", address: "100.64.0.1", online: true },
  { name: "pc-2", address: "100.64.0.2", online: true },
  { name: "pc-3", address: "100.64.0.3", online: false },
];
const web = (target: string): Shortcut => ({ id: "w", label: "Panel", type: "web", target, opensIn: "viewing-area" });

describe("shortcut model", () => {
  it("has the five types and the opener each one uses", () => {
    expect([...SHORTCUT_TYPES]).toEqual(["web", "vnc", "claude-code", "folder", "app"]);
    expect(SHORTCUT_TYPES.map(opensInFor)).toEqual(["viewing-area", "vnc-embedded", "external", "external", "external"]);
  });

  it("buildShortcut trims, derives opensIn and checks label and target", () => {
    expect(buildShortcut({ label: "  Line HMI ", type: "web", target: " http://pc-2:8080/hmi " }, "s1")).toEqual({
      id: "s1",
      label: "Line HMI",
      type: "web",
      target: "http://pc-2:8080/hmi",
      opensIn: "viewing-area",
    });
    expect(buildShortcut({ label: "Repo", type: "folder", target: "/home/grant/proj" }, "s2", "linux").opensIn).toBe("external");
    expect(() => buildShortcut({ label: "   ", type: "web", target: "http://pc-2/" }, "x")).toThrow(/label/);
    expect(() => buildShortcut({ label: "x".repeat(81), type: "web", target: "http://pc-2/" }, "x")).toThrow(/label/);
    expect(() => buildShortcut({ label: "Bad", type: "web", target: "javascript:alert(1)" }, "x")).toThrow(/target/);
    expect(() => buildShortcut({ label: "Bad", type: "folder", target: "relative/dir" }, "x", "linux")).toThrow(/target/);
  });

  it("the schema accepts a built shortcut and refuses extra keys, bad types and an opensIn that does not match", () => {
    const ok = web("http://pc-2/");
    expect(ShortcutSchema.safeParse(ok).success).toBe(true);
    expect(ShortcutsSchema.safeParse([ok, { ...ok, id: "w2" }]).success).toBe(true);
    expect(ShortcutSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(ShortcutSchema.safeParse({ ...ok, type: "ftp" }).success).toBe(false);
    expect(ShortcutSchema.safeParse({ ...ok, opensIn: "external" }).success).toBe(false);
    expect(ShortcutSchema.safeParse({ ...ok, label: "" }).success).toBe(false);
  });

  it("the primary shortcut is the first one", () => {
    expect(primaryShortcut([])).toBeNull();
    const a = web("http://pc-1/");
    const b = { ...web("http://pc-2/"), id: "b" };
    expect(primaryShortcut([a, b])).toEqual(a);
    expect(primaryShortcut([b, a])).toEqual(b);
  });

  it("health check: web and vnc shortcuts on an offline node are offline, on an online node online, else unknown", () => {
    expect(shortcutHealth(web("http://pc-3:8080/x"), NODES)).toBe("offline");
    expect(shortcutHealth(web("http://PC-2/"), NODES)).toBe("online");
    expect(shortcutHealth(web("http://100.64.0.3/"), NODES)).toBe("offline");
    expect(shortcutHealth({ ...web("x"), type: "vnc", target: "pc-3:5900", opensIn: "vnc-embedded" }, NODES)).toBe("offline");
    expect(shortcutHealth({ ...web("x"), type: "vnc", target: "pc-1", opensIn: "vnc-embedded" }, NODES)).toBe("online");
    expect(shortcutHealth(web("http://example.com/"), NODES)).toBe("unknown");
    expect(shortcutHealth(web("http://pc-3/"), [])).toBe("unknown");
    expect(shortcutHealth({ ...web("x"), type: "folder", target: "/pc-3", opensIn: "external" }, NODES)).toBe("unknown");
  });
});
