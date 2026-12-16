// SPDX-License-Identifier: AGPL-3.0-only
// The T9 member of the browser tests' fake bridge (Lydia): `window.distill.integrations` added on top of the T4 multi-library bridge (test/t4-fake-bridge.ts),
// which is installed first. It stands in for the main process's integration channels: the fake Agent (`jolt.pick`, `jolt.reveal`, `apps.open`) and the fake
// core (`clips`, `frag.sessions`, `frag.session`). Contract: test/T9-CONTRACT.md "The browser fake". Node side: `installT9` is serialised by
// `page.addInitScript(installT9, options)`, so its body uses nothing from this file; `t9(page)` is the test's handle on `window.__t9`.
// Install it with no options object at all to get a bridge with NO integrations member (the T5 / T4 fakes): `installT9` is simply not added.
import type { Page } from "@playwright/test";
import type { FakeClip, FakeFragSession } from "./fake-netting";
import type { FakePick } from "./fake-agent";

export interface T9Options {
  /** What `status()` answers; changes with `setStatus`. */
  status: { agent: boolean; host: boolean };
  clips?: FakeClip[];
  /** true = the host drops secret clips itself; false (default) = it lists them flagged, to prove Distill drops them. */
  hostFilters?: boolean;
  frag?: FakeFragSession[];
  /** The answers of the next `jolt.pick` calls, used once each; none left = null (Jolt's window closed). */
  picks?: (FakePick | null)[];
}

export type T9Api = "status" | "pick" | "reveal" | "open" | "clips" | "fragSessions" | "fragSession";
export interface T9Call {
  api: T9Api;
  /** The arguments exactly as the page passed them (JSON copy). */
  args: unknown;
  /** Date.now() in the page when the call arrived. */
  t: number;
}

/** Runs in the page (before the app's scripts, after installFakeBridge4 or installFakeBridge). Self-contained. */
export function installT9(opts: T9Options): void {
  const w = window as unknown as { distill: Record<string, unknown> };
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  let status = copy(opts.status);
  let clips = copy(opts.clips ?? []);
  let hostFilters = !!opts.hostFilters;
  let frag = copy(opts.frag ?? []);
  const picks = copy(opts.picks ?? []);
  let openReply: unknown = undefined;
  const failNext = new Map<string, string>();
  const calls: { api: string; args: unknown; t: number }[] = [];
  let sessionDelay = 0;
  const rec = (api: string, args: unknown) => calls.push({ api, args: copy(args === undefined ? null : args), t: Date.now() });
  const gate = (api: string, need: "agent" | "host") => {
    const f = failNext.get(api);
    if (f) {
      failNext.delete(api);
      throw new Error(f);
    }
    if (!status[need]) throw new Error(need === "agent" ? "unavailable: no Netting Agent" : "unavailable: no Netting host");
  };
  const integrations = {
    async status() {
      rec("status", undefined);
      return copy(status);
    },
    jolt: {
      async pick(req: unknown) {
        rec("pick", req);
        gate("pick", "agent");
        return picks.length ? picks.shift() : null;
      },
      async reveal(req: unknown) {
        rec("reveal", req);
        gate("reveal", "agent");
      },
    },
    apps: {
      async open(req: unknown) {
        rec("open", req);
        gate("open", "agent");
        return openReply === undefined ? undefined : copy(openReply);
      },
    },
    async clips(limit: unknown) {
      rec("clips", limit);
      gate("clips", "host");
      return copy(hostFilters ? clips.filter((c: { secret?: boolean }) => !c.secret) : clips).slice(0, typeof limit === "number" ? limit : 50);
    },
    frag: {
      async sessions() {
        rec("fragSessions", undefined);
        gate("fragSessions", "host");
        return frag.map((s: { id: string; title: string; startedAt: string; endedAt?: string; device: string; shots: unknown[] }) => ({ id: s.id, title: s.title, startedAt: s.startedAt, ...(s.endedAt ? { endedAt: s.endedAt } : {}), device: s.device, shots: s.shots.length }));
      },
      async session(id: unknown) {
        rec("fragSession", id);
        gate("fragSession", "host");
        if (sessionDelay) await new Promise((r) => setTimeout(r, sessionDelay));
        const s = frag.find((x: { id: string }) => x.id === id);
        if (!s) throw new Error(`not-found: ${String(id)}`);
        return copy(s);
      },
    },
  };
  w.distill.integrations = integrations;
  const api = {
    calls: () => copy(calls),
    clearCalls: () => void calls.splice(0),
    setStatus: (s: { agent: boolean; host: boolean }) => void (status = copy(s)),
    setClips: (c: unknown[]) => void (clips = copy(c) as typeof clips),
    setHostFilters: (on: boolean) => void (hostFilters = on),
    setFrag: (f: unknown[]) => void (frag = copy(f) as typeof frag),
    answerPick: (...next: unknown[]) => void picks.push(...(copy(next) as typeof picks)),
    /** The reply of the next and later `apps.open` calls (O12 test: Distill must ignore it). */
    setOpenReply: (r: unknown) => void (openReply = r),
    /** The next call of this api rejects with this message (once). */
    failNext: (api: string, message: string) => void failNext.set(api, message),
    /** Every `frag.session` call waits this many ms. */
    setSessionDelay: (ms: number) => void (sessionDelay = ms),
  };
  Object.defineProperty(window, "__t9", { value: Object.freeze(api), configurable: true });
}

type Api = {
  calls(): T9Call[];
  clearCalls(): void;
  setStatus(s: { agent: boolean; host: boolean }): void;
  setClips(c: FakeClip[]): void;
  setHostFilters(on: boolean): void;
  setFrag(f: FakeFragSession[]): void;
  answerPick(...next: (FakePick | null)[]): void;
  setOpenReply(r: unknown): void;
  failNext(api: string, message: string): void;
  setSessionDelay(ms: number): void;
};
type Handle = { __t9: Api };

/** The test's handle on window.__t9. */
export function t9(page: Page) {
  const calls = () => page.evaluate(() => (window as unknown as Handle).__t9.calls());
  return {
    calls: async (api?: T9Api) => (await calls()).filter((c) => !api || c.api === api),
    /** The calls the tests care about: everything but the status polls. */
    work: async () => (await calls()).filter((c) => c.api !== "status"),
    clearCalls: () => page.evaluate(() => (window as unknown as Handle).__t9.clearCalls()),
    setStatus: (s: { agent: boolean; host: boolean }) => page.evaluate((x) => (window as unknown as Handle).__t9.setStatus(x), s),
    setClips: (c: FakeClip[]) => page.evaluate((x) => (window as unknown as Handle).__t9.setClips(x), c),
    setHostFilters: (on: boolean) => page.evaluate((x) => (window as unknown as Handle).__t9.setHostFilters(x), on),
    setFrag: (f: FakeFragSession[]) => page.evaluate((x) => (window as unknown as Handle).__t9.setFrag(x), f),
    answerPick: (...next: (FakePick | null)[]) => page.evaluate((x) => (window as unknown as Handle).__t9.answerPick(...x), next),
    setOpenReply: (r: unknown) => page.evaluate((x) => (window as unknown as Handle).__t9.setOpenReply(x), r),
    failNext: (api: string, message: string) => page.evaluate((x) => (window as unknown as Handle).__t9.failNext(x.api, x.message), { api, message }),
    setSessionDelay: (ms: number) => page.evaluate((x) => (window as unknown as Handle).__t9.setSessionDelay(x), ms),
  };
}
