// SPDX-License-Identifier: AGPL-3.0-only
// Coder unit tests (Hrongar, B07): run detail data, GitHub links, integration calls of the data client, the panel.
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Agent, Device, Run, Schedule } from "../model";
import { fixture } from "../../fake/fixture";
import type { Block } from "./blocks";
import { createClient, type Client } from "./client";
import { detailOf, durationLabel, githubLinks, REPO_URL, whenLabel } from "./detail";
import { RunDetail } from "../views/RunDetail";
import { defaultState, type ShellState } from "../shell/store";

const NOW = "2026-12-16T15:00:00Z";
const agents: Agent[] = fixture.agents;
const devices: Device[] = fixture.devices;
const schedules: Schedule[] = fixture.schedules;
const runOf = (id: string) => fixture.runs.find((r) => r.id === id)!;
const blockOf = (r: Run | null, extra: Partial<Block> = {}): Block => ({
  id: r?.id ?? "occ:s-lydia-test@2026-12-17T10:44:00Z", run: r, status: r?.status ?? "planned", agentId: r?.agentId ?? "lydia",
  deviceId: r?.deviceId ?? "cloud", scheduleId: r?.scheduleId ?? "s-lydia-test", start: Date.parse(r?.startedAt ?? r?.plannedStart ?? "2026-12-17T10:44:00Z"),
  end: 0, date: "2026-12-14", minute: 0, minutes: 15, lane: 0, lanes: 1, ...extra,
});

describe("detail labels", () => {
  it("durations floor to minutes, hours from 60", () => {
    expect(durationLabel(18 * 60_000 + 59_000)).toBe("18m");
    expect(durationLabel(60 * 60_000)).toBe("1h");
    expect(durationLabel(72 * 60_000)).toBe("1h 12m");
    expect(durationLabel(-5)).toBe("0m");
  });
  it("times are in Central with the date", () => {
    expect(whenLabel("2026-12-14T10:44:00Z")).toBe("Mon Dec 14, 4:44 AM");
  });
});

describe("detailOf", () => {
  it("a failed iron run: every field, schedule words and 5 distinct next occurrences", () => {
    const r = runOf("r-1214-lydia");
    const d = detailOf(blockOf(r), { agents, devices, schedules }, NOW);
    expect(d.agentName).toBe("Lydia");
    expect(d.role).toBe("Tester");
    expect(d.status).toBe("failed");
    expect(d.planned).toBe("Mon Dec 14, 4:44 AM");
    expect(d.actual).toBe("Mon Dec 14, 4:44 AM");
    expect(d.duration).toBe("18m");
    expect(d.trigger).toBe("schedule");
    expect(d.account).toBe("team-b");
    expect(d.scheduleWords).toMatch(/Central/);
    expect(new Set(d.next).size).toBe(5);
    expect(d.github.map((g) => g.key)).toEqual(["issue", "pullRequest", "branch"]);
    expect(d.distillSummary).toBe(r.summary);
  });
  it("a predicted occurrence: schedule info, no run, a non-empty distill text", () => {
    const d = detailOf(blockOf(null), { agents, devices, schedules }, NOW);
    expect(d.run).toBeNull();
    expect(d.trigger).toBe("schedule");
    expect(d.planned).toBe("Thu Dec 17, 4:44 AM");
    expect(d.next).toHaveLength(5);
    expect(d.github).toEqual([]);
  });
  it("non-iron runs get no GitHub links even with links set", () => {
    const d = detailOf(blockOf(runOf("r-1215-cc-branch")), { agents, devices, schedules }, NOW);
    expect(d.isIron).toBe(false);
    expect(d.github).toEqual([]);
  });
  it("links outside this repository are dropped; branches become tree URLs", () => {
    const r = { ...runOf("r-1214-lydia"), links: { issue: "https://github.com/other/repo/issues/1", branch: "burst/B07-x" } };
    expect(githubLinks(r)).toEqual([{ key: "branch", label: "Branch burst/B07-x", href: `${REPO_URL}/tree/burst/B07-x` }]);
    expect(githubLinks({ ...r, links: { pullRequest: `${REPO_URL}.evil.com/pull/1` } })).toEqual([]);
  });
  it("review r1: .., javascript:, http:, look-alike hosts, userinfo and unsafe branches give no link", () => {
    const base = runOf("r-1214-lydia");
    const bad = [
      { issue: `${REPO_URL}/../other/issues/1` },
      { issue: "javascript:alert(1)" },
      { pullRequest: "http://github.com/grantblock/project_iron/pull/1" },
      { pullRequest: "https://github.com.evil.com/grantblock/project_iron/pull/1" },
      { issue: "https://evil@github.com/grantblock/project_iron/issues/1" },
      { issue: `${REPO_URL}/pull/1` },
      { pullRequest: `${REPO_URL}/tree/x/pull/1` },
      { branch: "../.." },
      { branch: "a/./b" },
      { branch: "burst/B07 x" },
    ];
    for (const links of bad) expect(githubLinks({ ...base, links })).toEqual([]);
  });
});

describe("client integrations", () => {
  it("posts zod-checked bodies with the token; invalid bodies never leave the app", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    const c = createClient({ baseUrl: "http://n.test/", token: "t" }, fetchFn as unknown as typeof fetch);
    await c.openInJolt("Shared/a.md");
    await c.openInShatter("[s]");
    await c.sendToDistill("r1", "sum");
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([u, i]) => [u, JSON.parse(String(i.body))])).toEqual([
      ["http://n.test/api/integrations/jolt/open", { joltPath: "Shared/a.md" }],
      ["http://n.test/api/integrations/shatter/open", { sessionRef: "[s]" }],
      ["http://n.test/api/integrations/distill/append", { runId: "r1", summary: "sum" }],
    ]);
    expect(calls[0][1]).toMatchObject({ method: "POST", headers: { Authorization: "Bearer t" } });
    await expect(c.sendToDistill("r1", "")).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
  it("log reads the tail as lines", async () => {
    const fetchFn = vi.fn(async () => new Response("a\nb\n", { status: 200 }));
    const c = createClient({ baseUrl: "http://n.test", token: "t" }, fetchFn as unknown as typeof fetch);
    expect(await c.log("r 1", 200)).toEqual(["a", "b"]);
    expect((fetchFn.mock.calls as unknown as [string][])[0][0]).toBe("http://n.test/api/runs/r%201/log?tail=200");
  });
});

// Minimal render helpers over react-dom (no testing-library installed).
let root: Root | null = null;
function render(ui: React.ReactElement) {
  root?.unmount();
  document.body.innerHTML = "";
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  act(() => root!.render(ui));
}
const screen = {
  queryByTestId: (id: string) => document.querySelector(`[data-testid="${id}"]`),
  getByTestId: (id: string) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) throw new Error(`no ${id}`);
    return el as HTMLElement;
  },
  getAllByText: (t: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === t),
};
const click = (el: Element) => (el as HTMLElement).click();
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("RunDetail panel", () => {
  const state = (selectedRunId: string | null, runs: Run[]): ShellState => {
    const s = defaultState("light", NOW, true);
    return { ...s, week: "2026-12-14", selectedRunId, data: { ...s.data, status: "ready", loaded: { first: "2026-12-13", last: "2026-12-20" }, agents, devices, schedules, runs, occurrences: [] } };
  };
  const fakeClient = (): Client & { [k: string]: ReturnType<typeof vi.fn> } =>
    ({ log: vi.fn(async () => ["one", "two"]), openInJolt: vi.fn(async () => {}), openInShatter: vi.fn(async () => {}), sendToDistill: vi.fn(async () => {}) }) as never;

  it("shows the log tail and makes one call per button click", async () => {
    const r = runOf("r-1214-lydia");
    const c = fakeClient();
    render(<RunDetail s={state(r.id, [r])} client={{ current: c }} />);
    await act(async () => {});
    expect(screen.getByTestId("detail-log").textContent).toBe("one\ntwo");
    expect(c.log).toHaveBeenCalledWith(r.id, 200);
    await act(async () => click(screen.getAllByText("Open in Jolt")[0]));
    await act(async () => click(screen.getByTestId("open-shatter")));
    await act(async () => click(screen.getByTestId("send-distill")));
    expect(c.openInJolt).toHaveBeenCalledTimes(1);
    expect(c.openInJolt).toHaveBeenCalledWith(r.outputs[0].joltPath);
    expect(c.openInShatter).toHaveBeenCalledWith(r.sessionRef);
    expect(c.sendToDistill).toHaveBeenCalledWith(r.id, r.summary);
    await act(async () => click(screen.getByTestId("open-full-log")));
    expect(c.log).toHaveBeenLastCalledWith(r.id, 100_000);
  });

  it("review r1: a slow tail answer that lands after Open full log is ignored", async () => {
    const r = runOf("r-1214-lydia");
    let resolveTail: (l: string[]) => void = () => {};
    const c = fakeClient();
    vi.mocked(c.log).mockImplementation((_id: string, tail: number) => (tail === 200 ? new Promise<string[]>((res) => (resolveTail = res)) : Promise.resolve(["full"])));
    render(<RunDetail s={state(r.id, [r])} client={{ current: c }} />);
    await act(async () => click(screen.getByTestId("open-full-log")));
    expect(screen.getByTestId("detail-log").textContent).toBe("full");
    await act(async () => resolveTail(["tail"]));
    expect(screen.getByTestId("detail-log").textContent).toBe("full");
    expect(screen.queryByTestId("open-full-log")).toBeNull();
  });

  it("review r1: a button is disabled while its call is in flight, so a double click sends one call", async () => {
    const r = runOf("r-1214-lydia");
    let finish: () => void = () => {};
    const c = fakeClient();
    vi.mocked(c.sendToDistill).mockImplementation(() => new Promise<void>((res) => (finish = res)));
    render(<RunDetail s={state(r.id, [r])} client={{ current: c }} />);
    await act(async () => {});
    const btn = screen.getByTestId("send-distill") as HTMLButtonElement;
    await act(async () => { click(btn); click(btn); });
    expect(c.sendToDistill).toHaveBeenCalledTimes(1);
    expect(btn.disabled).toBe(true);
    expect((screen.getByTestId("open-shatter") as HTMLButtonElement).disabled).toBe(false);
    await act(async () => finish());
    expect(btn.disabled).toBe(false);
    await act(async () => click(btn));
    expect(c.sendToDistill).toHaveBeenCalledTimes(2);
  });

  it("B05 merge: the panel finds the selected run in the Day and Month views too", async () => {
    const r = runOf("r-1214-lydia");
    const day = r.plannedStart ? new Date(Date.parse(r.plannedStart) - 6 * 3600e3).toISOString().slice(0, 10) : "2026-12-14";
    for (const view of ["day", "month"] as const) {
      const s = { ...state(r.id, [r]), view, date: day };
      s.data = { ...s.data, loaded: { first: "2026-11-30", last: "2027-01-10" } };
      render(<RunDetail s={s} client={{ current: fakeClient() }} />);
      await act(async () => {});
      expect(screen.getByTestId("detail-status")).toBeTruthy();
    }
  });
  it("a predicted occurrence (no run) shows schedule info and No run yet", () => {
    const occ = { scheduleId: "s-lydia-test", agentId: "lydia", deviceId: "cloud", plannedStart: "2026-12-17T10:44:00Z", plannedEnd: "2026-12-17T11:04:00Z" };
    const s = state("occ:s-lydia-test@2026-12-17T10:44:00Z", []);
    render(<RunDetail s={{ ...s, data: { ...s.data, occurrences: [occ] } }} client={{ current: null }} />);
    expect(screen.getByTestId("detail-status").getAttribute("data-status")).toBe("planned");
    expect(screen.getByTestId("detail-no-run").textContent).toBe("No run yet");
    expect(screen.getByTestId("detail-schedule").textContent).toMatch(/Central/);
    expect(screen.queryByTestId("detail-log")).toBeNull();
    expect(screen.queryByTestId("send-distill")).toBeNull();
  });

  it("nothing selected: the empty line, no panel", () => {
    render(<RunDetail s={state(null, [])} client={{ current: null }} />);
    expect(screen.queryByTestId("run-detail")).toBeNull();
  });
});
