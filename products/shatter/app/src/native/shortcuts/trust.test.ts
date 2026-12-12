// @vitest-environment node
// T7 review round 1 (Hrongar): a shortcut made on another PC never opens outside the app without a question.
import { describe, expect, it, vi } from "vitest";
import { INVOKE_CHANNELS } from "../bridge";
import { registerBridge, type IpcEventLike } from "../ipc";
import type { Runtime } from "../runtime";
import { DEFAULT_SETTINGS } from "../settings";
import type { Shortcut } from "../shortcut";
import { checkTarget } from "./paths";
import { sessionMarkdown } from "./markdown";
import { confirmText, needsConfirm, stampSave, type TrustRecord } from "./trust";

const app: Shortcut = { id: "a1", label: "HMI", type: "app", target: "C:\\Vendor\\Hmi.exe", opensIn: "external" };
const folder: Shortcut = { id: "f1", label: "Docs", type: "folder", target: "/home/grant/docs", opensIn: "external" };
const web: Shortcut = { id: "w1", label: "Panel", type: "web", target: "http://pc-2/", opensIn: "viewing-area" };

describe("needsConfirm", () => {
  it("asks for an external shortcut this PC has no record of, or whose type or target changed", () => {
    const record: TrustRecord = { a1: { type: "app", target: "C:\\Vendor\\Hmi.exe" } };
    expect(needsConfirm(app, record)).toBe(false);
    expect(needsConfirm({ ...app, target: "C:\\Evil\\x.exe" }, record)).toBe(true);
    expect(needsConfirm({ ...app, type: "folder" }, record)).toBe(true);
    expect(needsConfirm(folder, record)).toBe(true);
    expect(needsConfirm({ ...folder, type: "claude-code" }, {})).toBe(true);
    expect(needsConfirm(app, {})).toBe(true);
    expect(needsConfirm({ ...app, id: "__proto__" }, {})).toBe(true);
  });
  it("never asks for web or vnc (they never leave the app)", () => {
    expect(needsConfirm(web, {})).toBe(false);
    expect(needsConfirm({ ...web, type: "vnc", target: "pc-3:5900", opensIn: "vnc-embedded" }, {})).toBe(false);
  });
});

describe("stampSave", () => {
  it("new and retargeted shortcuts are this PC's; the rest keep their creator, whatever the page sent", () => {
    const prev = [{ ...app, createdBy: "pc-1" }, { ...folder, createdBy: "pc-2" }];
    const next = [{ ...app, label: "Renamed", createdBy: "pc-9" }, { ...folder, target: "/home/grant/other" }, web];
    const r = stampSave(prev, next, "pc-1", { other: { type: "folder", target: "/x" } });
    expect(r.list.map((x) => x.createdBy)).toEqual(["pc-1", "pc-1", "pc-1"]);
    expect(r.record).toEqual({ other: { type: "folder", target: "/x" }, f1: { type: "folder", target: "/home/grant/other" }, w1: { type: "web", target: "http://pc-2/" } });
    const keep = stampSave([{ ...folder, createdBy: "pc-2" }], [{ ...folder, label: "Docs 2", createdBy: "pc-1" }], "pc-1", {});
    expect(keep.list[0].createdBy).toBe("pc-2");
    expect(keep.record).toEqual({});
    expect(stampSave([folder], [], "pc-1", { f1: { type: "folder", target: folder.target } }).record).toEqual({});
  });
});

describe("confirmText", () => {
  it("names the type and the full path; Cancel is the default", () => {
    const t = confirmText({ ...app, createdBy: "pc-2" });
    expect(t.buttons).toEqual(["Open", "Cancel"]);
    expect(t.defaultId).toBe(1);
    expect(t.cancelId).toBe(1);
    expect(t.detail).toContain("App: C:\\Vendor\\Hmi.exe");
    expect(t.detail).toContain("pc-2");
  });
});

describe("shortcuts.open over IPC", () => {
  function setup(list: Shortcut[], record: TrustRecord, answer: boolean | null) {
    const handlers = new Map<string, (event: IpcEventLike, ...args: unknown[]) => unknown>();
    const openShortcut = vi.fn(async (sc: Shortcut) => ({ ok: true, opensIn: "external", path: sc.target }) as const);
    const confirmOpen = vi.fn(async () => answer === true);
    const saved: unknown[] = [];
    let rec = record;
    const runtime = { shortcuts: { list: async () => list, save: async (_id: string, l: Shortcut[]) => (saved.push(l), l) } } as unknown as Runtime;
    registerBridge({
      ipcMain: { handle: (c, l) => void handlers.set(c, l) },
      isTrusted: () => true,
      settings: { get: () => DEFAULT_SETTINGS, save: () => DEFAULT_SETTINGS },
      runtime,
      openShortcut,
      platform: "win32",
      pcName: () => "pc-1",
      trust: { read: () => rec, write: (r) => void (rec = r) },
      confirmOpen: answer === null ? undefined : confirmOpen,
    });
    const call = (m: keyof typeof INVOKE_CHANNELS, ...args: unknown[]) => handlers.get(INVOKE_CHANNELS[m])!({ senderFrame: { url: "shatter://app/" } }, ...args);
    return { call, openShortcut, confirmOpen, saved, record: () => rec };
  }

  it("a shortcut from another PC asks first: Cancel opens nothing, Open opens it", async () => {
    const no = setup([app], {}, false);
    expect(await no.call("shortcuts.open", "s", "a1")).toMatchObject({ ok: false });
    expect(no.confirmOpen).toHaveBeenCalledTimes(1);
    expect(no.openShortcut).not.toHaveBeenCalled();
    const yes = setup([app], {}, true);
    expect(await yes.call("shortcuts.open", "s", "a1")).toMatchObject({ ok: true });
    expect(yes.openShortcut).toHaveBeenCalledTimes(1);
    const none = setup([app], {}, null);
    expect(await none.call("shortcuts.open", "s", "a1")).toMatchObject({ ok: false });
    expect(none.openShortcut).not.toHaveBeenCalled();
  });

  it("a shortcut saved from this PC's window opens without a question", async () => {
    const t = setup([], {}, false);
    await t.call("shortcuts.save", "s", [app]);
    expect(t.record()).toEqual({ a1: { type: "app", target: app.target } });
    expect((t.saved[0] as Shortcut[])[0].createdBy).toBe("pc-1");
    const open = setup([app], t.record(), false);
    expect(await open.call("shortcuts.open", "s", "a1")).toMatchObject({ ok: true });
    expect(open.confirmOpen).not.toHaveBeenCalled();
  });
});

describe("review fixes: network paths and Markdown", () => {
  it("UNC, \\\\?\\ and \\\\.\\ paths are refused on every type and platform", () => {
    for (const t of ["\\\\server\\share\\docs", "//server/share", "\\\\?\\C:\\x", "\\\\.\\pipe\\x", "\\\\server\\share\\b.exe"]) {
      for (const type of ["folder", "claude-code", "app"] as const) expect(checkTarget(type, t, "win32").ok, `${type} ${t}`).toBe(false);
    }
    expect(checkTarget("folder", "//server/share", "linux").ok).toBe(false);
  });
  it("escapes HTML tags and leaves fenced code alone", () => {
    const s = { name: "A <b>x</b>", state: "wip" as const, tags: [], lastActivity: "2026-12-12T00:00:00.000Z" };
    const md = sessionMarkdown(s, { shortcuts: [{ label: "<img src=x onerror=alert(1)>", type: "web", target: "http://pc-2/" }], clips: [], summaries: [{ name: "s", body: "# T\n<script>x</script>\n```\n# not a heading\n<b>\n```\n## After" }] });
    expect(md.replace(/```[\s\S]*?```/, "")).not.toMatch(/<(b|img|script)/);
    expect(md).toContain("# A &lt;b&gt;x&lt;/b&gt;");
    expect(md).toContain("```\n# not a heading\n<b>\n```\n##### After");
    expect(md).toContain("#### T\n&lt;script&gt;x&lt;/script&gt;");
  });
});
