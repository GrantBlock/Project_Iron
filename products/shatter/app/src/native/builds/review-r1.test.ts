// @vitest-environment node
// S13 review round 1 (Hrongar): timeouts, redirects, answer size, path and output checks of the launcher client.
import { describe, expect, it, vi } from "vitest";
import { ACTION_TIMEOUT_MS, createBuildsService, LAUNCHER_SLOW, MAX_BODY_BYTES, readApp, STATUS_TIMEOUT_MS } from "./service";

const row = (over: Record<string, unknown> = {}) => ({ name: "hoard", folder: "products/hoard/app", port: 4401, path: "/", node: "[pc-1]", web: true, note: null, version: "0.1.0", branch: "development", running: false, status: "stopped", output: "", ...over });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** A fetch that never answers until its signal aborts. */
const hanging = (inits: RequestInit[]) =>
  vi.fn((_u: unknown, init?: RequestInit) => {
    inits.push(init ?? {});
    return new Promise<Response>((_res, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason)));
  });

describe("S13 r1: every launcher call has a timeout and refuses redirects", () => {
  it("status and start/stop pass a signal and redirect: error", async () => {
    const inits: RequestInit[] = [];
    const svc = createBuildsService({ env: {}, fetch: (async (u: unknown, init?: RequestInit) => (inits.push(init ?? {}), String(u).endsWith("/status") ? json({ apps: [row()] }) : json({ name: "hoard", status: "building" }, 202))) as typeof fetch });
    await svc.status();
    await svc.start("hoard");
    await svc.stop("hoard");
    expect(inits).toHaveLength(3);
    for (const i of inits) {
      expect(i.redirect).toBe("error");
      expect(i.signal).toBeInstanceOf(AbortSignal);
    }
  });
  // AbortSignal.timeout runs on Node's own timers: the test gives out signals it fires itself, and checks the delays.
  function timeouts() {
    const made: { ms: number; fire: () => void }[] = [];
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      const c = new AbortController();
      made.push({ ms, fire: () => c.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")) });
      return c.signal;
    });
    return { made, restore: () => spy.mockRestore() };
  }
  it("a launcher that never answers /status is offline once the status timeout fires", async () => {
    const t = timeouts();
    try {
      const svc = createBuildsService({ env: {}, fetch: hanging([]) as unknown as typeof fetch });
      const p = svc.status();
      await Promise.resolve();
      expect(t.made.map((m) => m.ms)).toEqual([STATUS_TIMEOUT_MS]);
      t.made[0].fire();
      expect(await p).toEqual({ online: false, apps: [] });
    } finally {
      t.restore();
    }
  });
  it("a start that never answers rejects with the 'did not answer' message once the action timeout fires", async () => {
    const t = timeouts();
    try {
      let first = true;
      const hang = hanging([]);
      const svc = createBuildsService({ env: {}, fetch: ((u: unknown, init?: RequestInit) => (first ? ((first = false), Promise.resolve(json({ apps: [row()] }))) : hang(u, init))) as typeof fetch });
      await svc.status();
      const p = svc.start("hoard").catch((e: Error) => e);
      await Promise.resolve();
      expect(t.made.map((m) => m.ms)).toEqual([STATUS_TIMEOUT_MS, ACTION_TIMEOUT_MS]);
      t.made[1].fire();
      expect(((await p) as Error).message).toBe(LAUNCHER_SLOW);
    } finally {
      t.restore();
    }
  });
});

describe("S13 r1: answer size, path and output", () => {
  it("an answer over the size cap is offline (declared or streamed)", async () => {
    const big = JSON.stringify({ apps: [row({ output: "x".repeat(MAX_BODY_BYTES) })] });
    const streamed = () => new Response(new Blob([big]).stream(), { status: 200 });
    expect(await createBuildsService({ env: {}, fetch: (async () => streamed()) as typeof fetch }).status()).toEqual({ online: false, apps: [] });
    expect(await createBuildsService({ env: {}, fetch: (async () => new Response(big, { status: 200 })) as typeof fetch }).status()).toEqual({ online: false, apps: [] });
  });
  it("a row's path must start with / and hold no whitespace", () => {
    expect(readApp(row({ path: "/hoard/" }))).not.toBeNull();
    for (const p of ["", "hoard/", "evil/x", "/a b", "@evil.example/", ":4401/"]) expect(readApp(row({ path: p })), p).toBeNull();
  });
  it("a failed row keeps only the last 40 lines of its output", () => {
    const out = Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n");
    const a = readApp(row({ status: "failed", output: out }))!;
    const lines = a.output.split("\n");
    expect(lines).toHaveLength(40);
    expect(lines[0]).toBe("line 60");
    expect(lines[39]).toBe("line 99");
  });
});
