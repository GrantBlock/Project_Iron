// SPDX-License-Identifier: AGPL-3.0-only
// T9 (Coder): the Settings view against a fake source: all-or-nothing Save, the address in use kept unless edited, the
// denylist sent only when changed, the enrolment code shown and never stored; and the browser source's localStorage copy.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type JoltSettings } from "../native/settings";
import { SettingsView } from "./Settings";
import { SETTINGS_KEY, browserSettingsSource, readStoredSettings, type SettingsSource } from "./source";

afterEach(cleanup);

function fakeSource(over: Partial<SettingsSource> = {}) {
  const saves: JoltSettings[] = [];
  const lists: string[][] = [];
  const source: SettingsSource = {
    load: async () => ({ saved: { ...DEFAULT_SETTINGS }, inUse: "127.0.0.1:41000" }),
    save: async (s) => (saves.push(s), s),
    info: async () => ({ coreAddress: "127.0.0.1:41001", enrolled: false }),
    enrolCode: async () => "T9QX-7MWN",
    newEnrolCode: async () => "T9QX-8MWN",
    denylist: async () => ["KeePassXC.exe", "t9-old.exe"],
    saveDenylist: async (l) => (lists.push(l), l),
    ...over,
  };
  return { source, saves, lists };
}
const view = (source: SettingsSource) =>
  render(<SettingsView source={source} netting="connected" prefs={{ theme: "aura", aura: "lichen" }} onTheme={vi.fn()} onAura={vi.fn()} onClose={vi.fn()} />);
const input = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const type = (id: string, v: string) => fireEvent.change(input(id), { target: { value: v } });

describe("SettingsView", () => {
  it("shows the address in use, the core address and the code; Save keeps the saved address when it was not edited", async () => {
    const f = fakeSource();
    view(f.source);
    await waitFor(() => expect(input("settings-agent-address").value).toBe("127.0.0.1:41000"));
    await waitFor(() => expect(screen.getByTestId("settings-enrol-code").textContent).toBe("T9QX-7MWN"));
    expect(screen.getByTestId("settings-core-address").textContent).toBe("127.0.0.1:41001");
    type("settings-history-size", "7.6");
    await act(async () => void fireEvent.click(screen.getByTestId("settings-save")));
    await waitFor(() => expect(screen.getByTestId("settings-status").textContent).toBe("Saved"));
    expect(f.saves).toEqual([{ agentAddress: "127.0.0.1:3800", historyMax: 8, maxMb: 250 }]);
    expect(f.lists).toHaveLength(0);
    expect(JSON.stringify({ ...localStorage })).not.toContain("T9QX");
  });

  it("refuses the whole Save when one field is refused", async () => {
    const f = fakeSource();
    view(f.source);
    await waitFor(() => expect(input("settings-agent-address").value).toBe("127.0.0.1:41000"));
    type("settings-agent-address", "192.168.1.5:3800");
    type("settings-history-size", "6");
    await act(async () => void fireEvent.click(screen.getByTestId("settings-save")));
    expect(screen.getByTestId("settings-error-agent").textContent).toMatch(/loopback/);
    expect(input("settings-agent-address").getAttribute("aria-invalid")).toBe("true");
    expect(f.saves).toHaveLength(0);
  });

  it("a changed denylist is sent once; defaults cannot be removed; a duplicate is refused", async () => {
    const f = fakeSource();
    view(f.source);
    await waitFor(() => expect(screen.getAllByTestId("denylist-item")).toHaveLength(2));
    expect(screen.getAllByTestId("denylist-item")[0]!.querySelector('[data-testid="denylist-remove"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove t9-old.exe" }));
    type("denylist-input", "t9-new.exe");
    fireEvent.click(screen.getByTestId("denylist-add"));
    type("denylist-input", "T9-NEW.EXE");
    fireEvent.click(screen.getByTestId("denylist-add"));
    expect(screen.getByTestId("settings-error-denylist").textContent).toMatch(/already/);
    await act(async () => void fireEvent.click(screen.getByTestId("settings-save")));
    await waitFor(() => expect(screen.getByTestId("settings-status").textContent).toBe("Saved"));
    expect(f.lists).toEqual([["KeePassXC.exe", "t9-new.exe"]]);
  });

  it("an edited address is saved; a denylist edit in the same Save is not sent and the list is read again", async () => {
    let reads = 0;
    const f = fakeSource({ denylist: async () => (reads++ === 0 ? ["KeePassXC.exe", "t9-old.exe"] : ["KeePassXC.exe", "t9-second.exe"]) });
    view(f.source);
    await waitFor(() => expect(screen.getAllByTestId("denylist-item")).toHaveLength(2));
    type("denylist-input", "t9-draft.exe");
    fireEvent.click(screen.getByTestId("denylist-add"));
    type("settings-agent-address", " LocalHost:3801 ");
    await act(async () => void fireEvent.click(screen.getByTestId("settings-save")));
    await waitFor(() => expect(screen.getByTestId("settings-status").textContent).toBe("Saved"));
    expect(f.saves[0]!.agentAddress).toBe("localhost:3801");
    expect(f.lists).toHaveLength(0);
    await waitFor(() => expect(screen.getAllByTestId("denylist-item").map((e) => e.getAttribute("data-name"))).toEqual(["KeePassXC.exe", "t9-second.exe"]));
    expect(screen.getByTestId("settings-note").textContent).toMatch(/not sent/);
  });

  it("an Agent that does not answer: no code, a dash for the core address", async () => {
    const f = fakeSource({ info: async () => ({ coreAddress: null, enrolled: null }) });
    view(f.source);
    await waitFor(() => expect(screen.getByTestId("settings-core-address").textContent).toBe("—"));
    expect(screen.queryByTestId("settings-enrol-code")).toBeNull();
  });
});

describe("browser source", () => {
  it("writes only the three fields on Save, sends the limits, and reads them back", async () => {
    localStorage.clear();
    const calls: string[] = [];
    const fetch = async (url: string, init?: { method?: string; body?: string }) => (calls.push(`${init?.method ?? "GET"} ${url} ${init?.body ?? ""}`), { ok: true, status: 200, json: async () => ({}) });
    const src = browserSettingsSource(fetch, "http://127.0.0.1:17811", () => localStorage);
    expect((await src.load()).saved).toEqual(DEFAULT_SETTINGS);
    expect(readStoredSettings(localStorage)).toBeNull();
    await src.save({ ...DEFAULT_SETTINGS, historyMax: 6, code: "T9QX-7MWN" } as JoltSettings);
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toEqual({ ...DEFAULT_SETTINGS, historyMax: 6 });
    expect(calls).toEqual([`PUT http://127.0.0.1:17811/v1/settings/clips {"historyMax":6,"maxBytes":262144000}`]);
    expect((await src.load()).inUse).toBe("127.0.0.1:17811");
  });
});
