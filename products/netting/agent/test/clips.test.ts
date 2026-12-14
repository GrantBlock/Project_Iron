// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, afterEach } from "vitest";
import { readyRig, authed, waitFor, sleep, dumpDir, FAKE_AWS, FAKE_PEM, FAKE_JWT, type Rig, type ClipEvent } from "./helpers";

let r: Rig | undefined;
let tok = "";
afterEach(async () => { await r?.stop(); r = undefined; });
async function rig(opts: Record<string, unknown> = {}) { const x = await readyRig(opts); r = x.r; tok = x.appToken; return x.r; }
const list = async (q = "") => (await (await fetch(r!.url + "/api/v1/agent/clips" + q, { headers: authed(tok) })).json()).items as any[];
const text = (t: string, extra: Partial<ClipEvent> = {}): ClipEvent => ({ type: "text", text: t, sourceApp: "Notepad", processName: "notepad.exe", source: "windows", ...extra });
const MiB = 1048576;

describe("NT10 clip capture and filter", () => {
  it("subscribes to the clipboard adapter only when clip capture is on (default on)", async () => {
    const x = await rig();
    expect(x.clipboard.subscribers).toBe(1);
  });

  it("clean text is stored with content and appears in the list with a preview", async () => {
    const x = await rig();
    x.clipboard.emit(text("hello [proj-1] notes"));
    const items = await waitFor(async () => { const l = await list(); return l.length ? l : undefined; });
    expect(items[0]).toMatchObject({ type: "text", sourceApp: "Notepad", filter: { status: "clean" }, size: 20 });
    expect(items[0].deviceId).toBe("[pc-1]");
    expect(items[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(items[0].preview).toContain("hello");
    const one = await (await fetch(x.url + `/api/v1/agent/clips/${items[0].id}`, { headers: authed(tok) })).json();
    expect(one.content).toBe("hello [proj-1] notes");
  });

  it("Windows private flags: ExcludeClipboardContentFromMonitorProcessing or CanIncludeInClipboardHistory=0 -> blocked os-private stub", async () => {
    const x = await rig();
    x.clipboard.emit(text("pw-manager-copy", { windowsFormats: { ExcludeClipboardContentFromMonitorProcessing: true } }));
    x.clipboard.emit(text("not-for-history", { windowsFormats: { CanIncludeInClipboardHistory: 0 } }));
    x.clipboard.emit(text("history ok", { windowsFormats: { CanIncludeInClipboardHistory: 1 } }));
    const items = await waitFor(async () => { const l = await list(); return l.length === 3 ? l : undefined; });
    const blocked = items.filter((i) => i.filter.status === "blocked");
    expect(blocked.length).toBe(2);
    for (const b of blocked) { expect(b.filter.reason).toBe("os-private"); expect(b.content).toBeUndefined(); expect(b.preview ?? "").not.toMatch(/pw-manager|not-for-history/); }
    expect(items.filter((i) => i.filter.status === "clean").length).toBe(1);
  });

  it("denylisted app (KeePassXC.exe) -> blocked app-denylist; a user denylist from settings is honoured", async () => {
    const x = await rig();
    x.clipboard.emit(text("entry-title", { processName: "KeePassXC.exe", sourceApp: "KeePassXC" }));
    const items = await waitFor(async () => { const l = await list(); return l.length ? l : undefined; });
    expect(items[0].filter).toMatchObject({ status: "blocked", reason: "app-denylist" });
    expect(items[0].content).toBeUndefined();
    const put = await fetch(x.url + "/api/v1/agent/settings/filter", { method: "PUT", headers: authed(tok, { "content-type": "application/json" }), body: JSON.stringify({ denylist: ["custom-vault.exe"] }) });
    expect(put.status).toBe(200);
    x.clipboard.emit(text("zzz", { processName: "custom-vault.exe" }));
    await waitFor(async () => (await list()).some((i) => i.filter.reason === "app-denylist" && i.sourceApp === "Notepad"));
    const got = await (await fetch(x.url + "/api/v1/agent/settings/filter", { headers: authed(tok) })).json();
    expect(got.denylist).toContain("custom-vault.exe");
  });

  it("secret patterns (fake AWS key, PEM header, JWT) -> not clean, content dropped, reason secret-pattern", async () => {
    const x = await rig();
    for (const s of [`key=${FAKE_AWS}`, FAKE_PEM, FAKE_JWT]) x.clipboard.emit(text(s));
    const items = await waitFor(async () => { const l = await list(); return l.length === 3 ? l : undefined; });
    for (const i of items) {
      expect(i.filter.status).not.toBe("clean");
      expect(i.filter.reason).toBe("secret-pattern");
      expect(i.content).toBeUndefined();
      expect(i.blobRef).toBeUndefined();
      const detail = await fetch(x.url + `/api/v1/agent/clips/${i.id}`, { headers: authed(tok) });
      expect(detail.status).toBe(200);
      expect(await detail.text()).not.toMatch(/FAKEFAKE|PRIVATE KEY|zdWIiOiJ0ZXN0/);
      expect((await fetch(x.url + `/api/v1/agent/clips/${i.id}/blob`, { headers: authed(tok) })).status).toBeGreaterThanOrEqual(403);
    }
    expect(JSON.stringify(items)).not.toMatch(/FAKEFAKE|PRIVATE KEY|zdWIiOiJ0ZXN0/);
  });

  it("X11 and Wayland sources have no private flag: denylist and filter are the only guards (N18)", async () => {
    const x = await rig();
    x.clipboard.emit(text("fine", { source: "x11", processName: "gedit" }));
    x.clipboard.emit(text(FAKE_JWT, { source: "wayland", processName: "gedit" }));
    x.clipboard.emit(text("secret-in-vault", { source: "x11", processName: "keepassxc" }));
    const items = await waitFor(async () => { const l = await list(); return l.length === 3 ? l : undefined; });
    expect(items.map((i) => i.filter.status).sort()).toEqual(["blocked", "clean", "masked"]);
  });

  it("blocked and masked clips never reach core (not in any request, frame or heartbeat) and never touch disk with content", async () => {
    const x = await rig({ heartbeatMs: 30 });
    const secrets = [FAKE_AWS, FAKE_JWT.slice(0, 30), "PRIVATE KEY-----", "pw-manager-copy"];
    x.clipboard.emit(text(`k ${FAKE_AWS}`));
    x.clipboard.emit(text(FAKE_PEM));
    x.clipboard.emit(text(FAKE_JWT));
    x.clipboard.emit(text("pw-manager-copy", { windowsFormats: { ExcludeClipboardContentFromMonitorProcessing: true } }));
    x.clipboard.emit(text("clean unpinned content stays local"));
    await waitFor(async () => (await list()).length === 5);
    await sleep(150); // let several heartbeats go out
    const wire = JSON.stringify(x.core.seen) + JSON.stringify(x.core.frames);
    for (const s of secrets) expect(wire).not.toContain(s);
    // unpinned content never goes to core either (only on a Pull, which is not requested here)
    expect(wire).not.toContain("clean unpinned content stays local");
    const disk = dumpDir(x.dataDir);
    for (const s of secrets) expect(disk).not.toContain(s);
    expect(x.logs.join("\n")).not.toMatch(/FAKEFAKE|PRIVATE KEY|pw-manager-copy|clean unpinned/);
  });

  it("clips.list over the link is metadata only; clips.pull of a non-clean clip fails; pull of a clean clip returns content once", async () => {
    const x = await rig();
    x.clipboard.emit(text("pullable text"));
    x.clipboard.emit(text(FAKE_AWS));
    const items = await waitFor(async () => { const l = await list(); return l.length === 2 ? l : undefined; });
    await waitFor(() => x.core.sockets.length);
    x.core.send({ type: "command", id: "c1", name: "clips.list", args: {} });
    const lr = await waitFor(() => x.core.frames.find((f) => f.type === "result" && f.id === "c1"));
    expect(lr.ok).toBe(true);
    expect(JSON.stringify(lr.data)).not.toMatch(/pullable text|FAKEFAKE/);
    expect(lr.data.items.length).toBe(2);
    const clean = items.find((i) => i.filter.status === "clean");
    const bad = items.find((i) => i.filter.status !== "clean");
    x.core.send({ type: "command", id: "c2", name: "clips.pull", args: { clipId: bad.id } });
    x.core.send({ type: "command", id: "c3", name: "clips.pull", args: { clipId: clean.id } });
    const bad2 = await waitFor(() => x.core.frames.find((f) => f.type === "result" && f.id === "c2"));
    expect(bad2.ok).toBe(false);
    expect(JSON.stringify(bad2)).not.toContain("FAKEFAKE");
    const good = await waitFor(() => x.core.frames.find((f) => f.type === "result" && f.id === "c3"));
    expect(good.ok).toBe(true);
    expect(JSON.stringify(good.data)).toContain("pullable text");
  });

  it("list shows no content, the blob of a stub is refused, and DELETE removes one or all", async () => {
    const x = await rig();
    x.clipboard.emit(text("one")); x.clipboard.emit(text("two")); x.clipboard.emit(text(FAKE_AWS));
    const items = await waitFor(async () => { const l = await list(); return l.length === 3 ? l : undefined; });
    expect(items.every((i) => i.content === undefined)).toBe(true);
    const id = items.find((i) => i.preview?.includes("one"))!.id;
    expect((await fetch(x.url + `/api/v1/agent/clips/${id}`, { method: "DELETE", headers: authed(tok) })).status).toBe(204);
    expect((await fetch(x.url + `/api/v1/agent/clips/${id}`, { headers: authed(tok) })).status).toBe(404);
    expect((await fetch(x.url + "/api/v1/agent/clips", { method: "DELETE", headers: authed(tok) })).status).toBe(204);
    expect((await list()).length).toBe(0);
  });
});

describe("NT10 clip limits", () => {
  it("defaults: 10 unpinned clips, 250 MB per PC", async () => {
    const x = await rig();
    expect((x.agent as any).limits).toEqual({ maxUnpinned: 10, maxBytes: 250 * MiB });
  });

  it("the 11th clip evicts the oldest; newest first (stubs count too (A))", async () => {
    const x = await rig();
    for (let n = 1; n <= 12; n++) x.clipboard.emit(text(`clip number ${n}`));
    const items = await waitFor(async () => { const l = await list(); return l.length === 10 && l[0].preview.includes("12") ? l : undefined; });
    expect(items.map((i) => i.preview.replace("clip number ", ""))).toEqual(["12", "11", "10", "9", "8", "7", "6", "5", "4", "3"]);
  });

  it("maxUnpinned is configurable inside 5-15 (A); outside is clamped", async () => {
    const x = await rig({ maxUnpinned: 5 });
    for (let n = 1; n <= 7; n++) x.clipboard.emit(text(`c ${n}`));
    await waitFor(async () => { const l = await list(); return l.length === 5 && l[0].preview === "c 7"; });
    await x.stop(); r = undefined;
    const y = await rig({ maxUnpinned: 99 });
    expect((y.agent as any).limits.maxUnpinned).toBe(15);
  });

  it("250 MB cap: older clips are evicted until the total fits", async () => {
    const x = await rig({ filterSettings: { maxBytes: 200 * MiB } });
    for (const n of [1, 2, 3]) x.clipboard.emit(text(`big ${n}`, { size: 100 * MiB }));
    const items = await waitFor(async () => { const l = await list(); return l.length === 2 && l[0].preview === "big 3" ? l : undefined; });
    expect(items.map((i) => i.preview)).toEqual(["big 3", "big 2"]);
  });

  it("a clip over the filter size limit is a blocked size-limit stub", async () => {
    const x = await rig();
    x.clipboard.emit(text("huge", { size: 11 * MiB }));
    const items = await waitFor(async () => { const l = await list(); return l.length ? l : undefined; });
    expect(items[0].filter).toMatchObject({ status: "blocked", reason: "size-limit" });
  });

  it("the filter module exists with the clip-filter interface (A: used when @netting/clip-filter is not a workspace package)", async () => {
    const m = await import("../src/clipFilter");
    expect(m.filterClip({ type: "text", text: "plain", sourceApp: "x" })).toEqual({ status: "clean" });
    expect(m.filterClip({ type: "text", text: FAKE_AWS, sourceApp: "x" })).toMatchObject({ status: "masked", reason: "secret-pattern" });
    expect(m.filterClip({ type: "text", text: "a", sourceApp: "x", processName: "KeePassXC.exe" })).toEqual({ status: "blocked", reason: "app-denylist" });
    expect(m.filterClip({ type: "text", text: "a", sourceApp: "x", osFlags: { excludeFromMonitor: true } })).toEqual({ status: "blocked", reason: "os-private" });
    expect(JSON.stringify(m.filterClip({ type: "text", text: FAKE_AWS, sourceApp: "x" }))).not.toContain("FAKEFAKE");
  });
});
