// SPDX-License-Identifier: AGPL-3.0-only
// The T10 members of the browser tests' fake bridge (Lydia): `window.distill.ai` ({ status, run }) on top of the T4 multi-library bridge (installed first), the
// Settings-free part of the main process's routing (host -> core, else Claude, else unavailable, as test/T10-CONTRACT.md "Main process") and a record of every
// `store.write` / `store.create` option the page passes (the `origin: "ai"` of AI notes). The routing itself is proved by test/t10-ipc.test.ts and the Electron spec;
// here it only lets the page tests see what the page does with each answer. Node side: `installT10` is serialised by `page.addInitScript(installT10, options)`,
// so its body uses nothing from this file (the fake text is a copy of test/fake-ai's `fakeAiText`); `t10(page)` is the test's handle on it.
import type { Page } from "@playwright/test";

export interface T10Options {
  /** `null` = a bridge with no `ai` member at all (the T4 / T5 / T6 fakes): the shell stays as T1 built it. */
  status: { host: boolean; claude: boolean } | null;
}
export interface T10Call {
  /** "run" = a request the page made; "status" = a poll. */
  api: "run" | "status";
  /** Where the fake routed a run: "core" (host up) or "claude" (no host, Claude set); null for a poll or a run that found neither. */
  service: "core" | "claude" | null;
  args: unknown;
  t: number;
}
export interface StoreCall { api: "write" | "create"; library: string; path: string; opts: unknown; t: number }

/** Runs in the page (before the app's scripts, after installFakeBridge4). Self-contained. */
export function installT10(opts: T10Options): void {
  const w = window as unknown as { distill: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  let status = opts.status ? copy(opts.status) : null;
  const calls: { api: string; service: string | null; args: unknown; t: number }[] = [];
  const storeCalls: { api: string; library: string; path: string; opts: unknown; t: number }[] = [];
  const clipboard: string[] = [];
  let failNext: string | null = null;
  let delay = 0;
  let held: (() => void)[] | null = null;
  const words = (s: string, n: number) => s.trim().split(/\s+/).slice(0, n).join(" ");
  const tighten = (sel: string) => `${words(sel, 4).replace(/[.,;:]+$/, "")}.`;
  const TAGS = ["zeta", "jam", "conveyor", "guide", "line3", "retrofit", "shutdown"];
  const fakeText = (b: { action: string; noteId: string; selection?: string; input: string }): string => {
    const src = b.selection && b.selection.trim() ? b.selection : b.input;
    switch (b.action) {
      case "summarize":
        return `FAKE-AI summary of ${b.noteId}: ${words(src, 6)}.`;
      case "extract-actions":
        return "- [ ] Reset side guide to 11-1/4 in at roller 14\n- [ ] Add a 2 in lead-in before the merge\n- [ ] Re-run the jam count for one shift owner: maintenance";
      case "condense-frag":
        return `## Context\nFAKE-AI context of ${b.noteId}\n\n## What was found\n${words(src, 6)}.\n\n## Decisions\n- Keep the guide\n\n## Actions\n- [ ] Check the October change log`;
      case "suggest":
        return `Title: FAKE-AI title for ${b.noteId}\nTags: ${TAGS.map((t) => `#${t}`).join(" ")}`;
      default:
        return tighten(src);
    }
  };
  if (status) {
    w.distill.ai = {
      async status() {
        calls.push({ api: "status", service: null, args: null, t: Date.now() });
        return copy(status);
      },
      async run(req: { action: string; noteId: string; selection?: string; input: string }) {
        const service = status?.host ? "core" : status?.claude ? "claude" : null;
        calls.push({ api: "run", service, args: copy(req), t: Date.now() });
        if (!service) throw new Error("unavailable: no AI service is set up");
        if (failNext !== null) {
          const m = failNext;
          failNext = null;
          throw new Error(m);
        }
        if (held) await new Promise<void>((r) => held!.push(r));
        if (delay) await new Promise((r) => setTimeout(r, delay));
        return { service, text: fakeText(req) };
      },
    };
  }
  // What the page passes to store.write / store.create (the options the tests look at), then the call goes on to the T4 fake.
  const store = w.distill.store;
  for (const api of ["write", "create"] as const) {
    const orig = store[api].bind(store);
    store[api] = (...a: unknown[]) => {
      storeCalls.push({ api, library: String(a[0]), path: String(a[1]), opts: copy(a[3] ?? null), t: Date.now() });
      return orig(...a);
    };
  }
  // The clipboard: Copy on an AI note goes here, nothing leaves the page.
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => void clipboard.push(String(t)), readText: async () => clipboard.at(-1) ?? "" }, configurable: true });
  const api = {
    calls: () => copy(calls),
    clearCalls: () => void calls.splice(0),
    storeCalls: () => copy(storeCalls),
    clipboard: () => copy(clipboard),
    setStatus: (s: { host: boolean; claude: boolean }) => void (status = copy(s)),
    /** The next `run` rejects with this message (once). */
    failNext: (m: string) => void (failNext = m),
    /** Every `run` answers `ms` late. */
    setDelay: (ms: number) => void (delay = ms),
    /** Runs wait until `release()` (a slow service), to see the busy state. */
    hold: () => void (held = []),
    release: () => {
      const h = held ?? [];
      held = null;
      for (const r of h) r();
    },
  };
  Object.defineProperty(window, "__t10", { value: Object.freeze(api), configurable: true });
}

type Api = {
  calls(): T10Call[];
  clearCalls(): void;
  storeCalls(): StoreCall[];
  clipboard(): string[];
  setStatus(s: { host: boolean; claude: boolean }): void;
  failNext(m: string): void;
  setDelay(ms: number): void;
  hold(): void;
  release(): void;
};
type Handle = { __t10: Api };

/** The test's handle on window.__t10. */
export function t10(page: Page) {
  return {
    calls: async (api?: "run" | "status") => (await page.evaluate(() => (window as unknown as Handle).__t10.calls())).filter((c) => !api || c.api === api),
    /** The runs the page made, oldest first (polls left out). */
    runs: async () => (await page.evaluate(() => (window as unknown as Handle).__t10.calls())).filter((c) => c.api === "run"),
    clearCalls: () => page.evaluate(() => (window as unknown as Handle).__t10.clearCalls()),
    storeCalls: () => page.evaluate(() => (window as unknown as Handle).__t10.storeCalls()),
    clipboard: () => page.evaluate(() => (window as unknown as Handle).__t10.clipboard()),
    setStatus: (s: { host: boolean; claude: boolean }) => page.evaluate((x) => (window as unknown as Handle).__t10.setStatus(x), s),
    failNext: (m: string) => page.evaluate((x) => (window as unknown as Handle).__t10.failNext(x), m),
    setDelay: (ms: number) => page.evaluate((x) => (window as unknown as Handle).__t10.setDelay(x), ms),
    hold: () => page.evaluate(() => (window as unknown as Handle).__t10.hold()),
    release: () => page.evaluate(() => (window as unknown as Handle).__t10.release()),
  };
}
