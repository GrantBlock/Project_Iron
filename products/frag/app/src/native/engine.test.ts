// @vitest-environment node
// T4 (Lydia, written before the code): the Engine adapter, `src/native/engine.ts`, main process, every dependency passed in.
// Nothing here runs a real `claude` or opens a socket. Spec: ../../SPEC.md "Engine"; ticket: ../../tickets/T4-engine.md.
//
// ===================== THE CONTRACT (for Hrongar) =====================
//
//   export function createEngine(deps: EngineDeps): Engine
//
//   interface EngineDeps {
//     /** Read on every call (never cached): Settings nettingHost ("" = none) and claudePath ("" = none). */
//     settings: () => { nettingHost: string; claudePath: string };
//     /** The global fetch's shape. Only these members are used. */
//     fetch: (url: string, init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string; signal?: unknown })
//              => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
//     /** Starts a child process (main.cjs wraps node:child_process.spawn). The engine registers ALL its callbacks
//      *  right after spawn returns, and never touches anything but this interface. */
//     spawn: (command: string, args: string[], options: { cwd: string; env: Record<string, string | undefined> }) => ChildLike;
//     env: Record<string, string | undefined>;          // process.env
//     isPackaged: boolean;                              // app.isPackaged
//     capturesDir: string;                              // <user data>/Local/captures
//     path: Pick<typeof import("node:path"), "resolve" | "relative" | "isAbsolute" | "sep">;
//     timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
//   }
//   interface ChildLike {
//     writeStdin(text: string): void;  closeStdin(): void;
//     onStdout(cb: (chunk: string) => void): void;  onStderr(cb: (chunk: string) => void): void;
//     onExit(cb: (code: number | null) => void): void;                       // fired once, after the output
//     onError(cb: (err: { code?: string; message: string }) => void): void;  // spawn failure; code "ENOENT" = no such program
//     kill(): void;
//   }
//   interface Engine {
//     status(): Promise<{ route: "netting" | "claude" | "off"; detail: string }>;   // checks afresh on every call; never rejects
//     ask(req: { prompt: string; imagePath?: string }): Promise<{ answer: string; seen: string[]; assumed: string[] }>;
//   }
//   export const NETTING_HEALTH_TIMEOUT_MS = 2000;  export const CLAUDE_TIMEOUT_MS = 60000;
//
// status() order (SPEC "Engine"):
//   1. Settings nettingHost non-empty -> GET `<host>/v1/health` (trailing "/" trimmed; no scheme -> "http://" is put in front (A)),
//      raced against a timer of exactly NETTING_HEALTH_TIMEOUT_MS. HTTP ok -> { route: "netting", detail: <host> }. Not ok, thrown,
//      or timed out -> go on to 2. An empty nettingHost skips Netting without calling fetch at all.
//   2. The Claude Code program: `FRAG_CLAUDE_BIN` from env, but ONLY when isPackaged is false (a packaged app ignores it); else Settings
//      claudePath when non-empty; else "claude" (found on PATH). Run `<bin> auth status` (args exactly ["auth","status"]).
//      onError code ENOENT -> the program is missing; exit 0 -> signed in -> { route: "claude", detail: "Claude Code (<bin>)" };
//      exit non-zero -> signed out.
//   3. Otherwise { route: "off", detail } where detail names the reason(s): contains "not found" when the program is missing,
//      "not signed in" when it is signed out, and "no Netting host" when nettingHost is empty.
//
// ask({ prompt, imagePath }): throws plain-language Errors (never raw codes). It calls status() first and uses that route.
//   - Every route refuses an imagePath that is not inside capturesDir (after path.resolve; "../" tricks and sibling folders such as
//     "<capturesDir>-evil" count as outside): Error whose message contains "captures folder". Nothing is fetched or spawned.
//   - An empty/whitespace-only prompt (or non-string) -> Error containing "question".
//   - route "off" -> Error whose message is exactly AI_OFF_MESSAGE.
//   - route "netting" -> POST `<host>/v1/ai/run`, header content-type application/json, body JSON.stringify of exactly
//       { action: "frag.ask", input: { prompt, images: [imagePath] | [] }, stream: true }.
//     The reply body is newline-delimited JSON (A, Draft): each line `{"text": "<chunk>"}`; blank lines and lines without a string
//     `text` are ignored; the chunks are joined, then parsed like Claude's answer (below). A non-ok HTTP status or a thrown fetch ->
//     Error containing "Netting host" (and the HTTP status number when there is one).
//   - route "claude" -> spawn(<bin>, [...], { cwd: capturesDir, env }) with args containing "-p", "--output-format" followed by "json",
//     and "--allowedTools" followed by "Read" (A: read-only). The prompt goes on STDIN (not in args): stdin contains the prompt, the
//     imagePath when given, and asks for JSON with the words answer, seen, assumed. Then closeStdin().
//       stdout is Claude Code's `--output-format json` result: { "type":"result", "is_error":boolean, "result": "<text>", ... }.
//       The `result` text is the model's reply: JSON { answer, seen, assumed } (a ```json fence around it is tolerated (A)).
//     60 s timer (exactly CLAUDE_TIMEOUT_MS): on fire -> kill() the child, reject with a message containing "60 seconds".
//     Errors (all plain words): program missing (ENOENT) -> contains "Claude Code was not found"; signed out (the status check says
//     so) -> contains "not signed in"; the exit is non-zero or is_error is true and stdout+stderr mention "limit" (any case) ->
//     contains "over the limit"; any other failure -> contains "Claude Code" and the first line of stderr / the result text.
//   - Answer parsing (both routes): JSON object with a string `answer` -> { answer, seen: strings of `seen` ([] if not an array),
//     assumed: same }; anything else (plain text, JSON without answer) -> { answer: <the text, trimmed>, seen: [], assumed: [] }.
//   - Non-JSON stdout (no { "result" } wrapper at all) with exit 0 -> the trimmed stdout is the text to parse.

import path from "node:path";
import { describe, expect, it } from "vitest";
import { AI_OFF_MESSAGE, CLAUDE_TIMEOUT_MS, createEngine, NETTING_HEALTH_TIMEOUT_MS, type EngineDeps } from "./engine";

const CAPTURES = "/ud/Frag/Local/captures";
const SHOT = `${CAPTURES}/snap-20261211-100905.png`;
const RECORDED = { answer: "The shot shows a PLC rung with an open contact.", seen: ["a ladder rung", "tag Start_PB"], assumed: ["the tag is a push button"] };

/** Claude Code's `--output-format json` stdout for a reply text. */
const claudeResult = (text: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "result", subtype: "success", is_error: false, duration_ms: 1200, num_turns: 1, result: text, session_id: "s-1", total_cost_usd: 0, ...extra });

interface Behaviour {
  stdout?: string;
  stderr?: string;
  code?: number | null;
  error?: { code?: string; message: string };
  hang?: boolean;
}
interface Call {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string | undefined>;
  stdin: string;
  closed: boolean;
  killed: boolean;
}

function harness(over: { settings?: { nettingHost: string; claudePath: string }; env?: Record<string, string | undefined>; isPackaged?: boolean; fetch?: EngineDeps["fetch"]; spawn?: (call: Call) => Behaviour } = {}) {
  const calls: Call[] = [];
  const fetches: { url: string; init: Parameters<EngineDeps["fetch"]>[1] }[] = [];
  const timers: { id: number; fn: () => void; ms: number; live: boolean }[] = [];
  const settings = over.settings ?? { nettingHost: "", claudePath: "" };
  const behave =
    over.spawn ??
    ((c: Call): Behaviour => (c.args[0] === "auth" ? { code: 0, stdout: "Logged in as someone\n" } : { code: 0, stdout: claudeResult(JSON.stringify(RECORDED)) }));
  const deps: EngineDeps = {
    settings: () => settings,
    fetch:
      over.fetch ??
      (async () => {
        throw new Error("fetch failed");
      }),
    spawn: (command, args, options) => {
      const call: Call = { command, args, cwd: options.cwd, env: options.env, stdin: "", closed: false, killed: false };
      calls.push(call);
      const cb: { out?: (s: string) => void; err?: (s: string) => void; exit?: (c: number | null) => void; error?: (e: { code?: string; message: string }) => void } = {};
      // Real timers on purpose (not the engine's injected ones): the child answers a moment after the engine has wired it.
      setTimeout(() => {
        if (call.killed) return;
        const b = behave(call);
        if (b.hang) return;
        if (b.error) return cb.error?.(b.error);
        if (b.stdout) cb.out?.(b.stdout);
        if (b.stderr) cb.err?.(b.stderr);
        cb.exit?.(b.code ?? 0);
      }, 5);
      return {
        writeStdin: (t) => void (call.stdin += t),
        closeStdin: () => void (call.closed = true),
        onStdout: (f) => void (cb.out = f),
        onStderr: (f) => void (cb.err = f),
        onExit: (f) => void (cb.exit = f),
        onError: (f) => void (cb.error = f),
        kill: () => void (call.killed = true),
      };
    },
    env: over.env ?? {},
    isPackaged: over.isPackaged ?? false,
    capturesDir: CAPTURES,
    path: path.posix,
    timers: {
      setTimeout: (fn, ms) => {
        const t = { id: timers.length + 1, fn, ms, live: true };
        timers.push(t);
        return t.id;
      },
      clearTimeout: (h) => {
        const t = timers.find((x) => x.id === h);
        if (t) t.live = false;
      },
    },
  };
  // The fetch given by a test is wrapped to record the calls.
  const inner = deps.fetch;
  deps.fetch = (url, init) => {
    fetches.push({ url, init });
    return inner(url, init);
  };
  const fire = (ms: number) => {
    for (const t of timers.filter((x) => x.live && x.ms === ms)) {
      t.live = false;
      t.fn();
    }
  };
  const waitFor = async (cond: () => boolean) => {
    for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 2));
    expect(cond()).toBe(true);
  };
  return { engine: createEngine(deps), deps, calls, fetches, timers, fire, waitFor };
}

const ok = (body = "") => ({ ok: true, status: 200, text: async () => body });
const nettingFetch = (run: string, health: { ok: boolean; status: number } = { ok: true, status: 200 }): EngineDeps["fetch"] => async (url) =>
  url.endsWith("/v1/health") ? { ...health, text: async () => "{}" } : ok(run);
const ndjson = (...chunks: string[]) => chunks.map((t) => JSON.stringify({ text: t })).join("\n") + "\n";

describe("constants", () => {
  it("2 s Netting health timeout, 60 s Claude timeout", () => {
    expect([NETTING_HEALTH_TIMEOUT_MS, CLAUDE_TIMEOUT_MS]).toEqual([2000, 60000]);
  });
  it("the off message is the one the chat shows", () => {
    expect(AI_OFF_MESSAGE).toBe("AI is off: no Netting host is reachable and this PC is not connected to Claude.");
  });
});

describe("status: Netting first", () => {
  it("a reachable host -> netting; GET <host>/v1/health; the program is never started", async () => {
    const h = harness({ settings: { nettingHost: "http://netting.test:8080", claudePath: "" }, fetch: nettingFetch("") });
    const s = await h.engine.status();
    expect(s.route).toBe("netting");
    expect(s.detail).toContain("netting.test");
    expect(h.fetches).toHaveLength(1);
    expect(h.fetches[0].url).toBe("http://netting.test:8080/v1/health");
    expect(h.fetches[0].init.method).toBe("GET");
    expect(h.calls).toHaveLength(0);
  });

  it("a trailing slash is trimmed and a host without a scheme gets http:// (A)", async () => {
    const a = harness({ settings: { nettingHost: "http://netting.test/", claudePath: "" }, fetch: nettingFetch("") });
    await a.engine.status();
    expect(a.fetches[0].url).toBe("http://netting.test/v1/health");
    const b = harness({ settings: { nettingHost: "netting.test:8080", claudePath: "" }, fetch: nettingFetch("") });
    await b.engine.status();
    expect(b.fetches[0].url).toBe("http://netting.test:8080/v1/health");
  });

  it("an empty nettingHost skips Netting: fetch is never called", async () => {
    const h = harness();
    const s = await h.engine.status();
    expect(h.fetches).toHaveLength(0);
    expect(s.route).toBe("claude");
  });

  it("the health check is raced against a 2 s timer: a host that never answers falls through to Claude", async () => {
    const h = harness({ settings: { nettingHost: "http://netting.test", claudePath: "" }, fetch: () => new Promise(() => {}) });
    const p = h.engine.status();
    await h.waitFor(() => h.timers.some((t) => t.ms === NETTING_HEALTH_TIMEOUT_MS && t.live));
    h.fire(NETTING_HEALTH_TIMEOUT_MS);
    expect((await p).route).toBe("claude");
  });

  it("Netting down (thrown) or unhealthy (HTTP 503) + CLI signed in -> claude", async () => {
    const down = harness({ settings: { nettingHost: "http://netting.test", claudePath: "" } });
    expect((await down.engine.status()).route).toBe("claude");
    const sick = harness({ settings: { nettingHost: "http://netting.test", claudePath: "" }, fetch: nettingFetch("", { ok: false, status: 503 }) });
    expect((await sick.engine.status()).route).toBe("claude");
  });
});

describe("status: direct Claude", () => {
  it("signed in: `auth status` exits 0 -> claude, args exactly [auth, status], program `claude` from PATH", async () => {
    const h = harness();
    const s = await h.engine.status();
    expect(s.route).toBe("claude");
    expect(s.detail).toContain("Claude Code");
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].command).toBe("claude");
    expect(h.calls[0].args).toEqual(["auth", "status"]);
  });

  it("Settings claudePath is the program when set", async () => {
    const h = harness({ settings: { nettingHost: "", claudePath: "C:/Tools/claude.exe" } });
    await h.engine.status();
    expect(h.calls[0].command).toBe("C:/Tools/claude.exe");
  });

  it("CLI missing (ENOENT) -> off, the detail says not found and that there is no Netting host", async () => {
    const h = harness({ spawn: () => ({ error: { code: "ENOENT", message: "spawn claude ENOENT" } }) });
    const s = await h.engine.status();
    expect(s.route).toBe("off");
    expect(s.detail).toMatch(/not found/i);
    expect(s.detail).toMatch(/no Netting host/i);
  });

  it("CLI present but `auth status` exits non-zero -> off (signed out)", async () => {
    const h = harness({ spawn: () => ({ code: 1, stderr: "Not logged in\n" }) });
    const s = await h.engine.status();
    expect(s.route).toBe("off");
    expect(s.detail).toMatch(/not signed in/i);
  });

  it("status never rejects, whatever the dependencies do", async () => {
    const h = harness({ settings: { nettingHost: "http://netting.test", claudePath: "" }, spawn: () => ({ error: { message: "boom" } }) });
    await expect(h.engine.status()).resolves.toMatchObject({ route: "off" });
  });

  it("is checked afresh on every call: a CLI that signs in later is seen", async () => {
    let signedIn = false;
    const h = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: signedIn ? 0 : 1 } : {}) });
    expect((await h.engine.status()).route).toBe("off");
    signedIn = true;
    expect((await h.engine.status()).route).toBe("claude");
  });
});

describe("FRAG_CLAUDE_BIN", () => {
  it("is the program when the app is not packaged (tests only)", async () => {
    const h = harness({ env: { FRAG_CLAUDE_BIN: "/fixtures/fake-claude.mjs" }, settings: { nettingHost: "", claudePath: "C:/Tools/claude.exe" } });
    await h.engine.status();
    expect(h.calls[0].command).toBe("/fixtures/fake-claude.mjs");
  });

  it("is ignored by a packaged app: Settings claudePath, else PATH", async () => {
    const withPath = harness({ isPackaged: true, env: { FRAG_CLAUDE_BIN: "/fixtures/fake-claude.mjs" }, settings: { nettingHost: "", claudePath: "C:/Tools/claude.exe" } });
    await withPath.engine.status();
    expect(withPath.calls[0].command).toBe("C:/Tools/claude.exe");
    const bare = harness({ isPackaged: true, env: { FRAG_CLAUDE_BIN: "/fixtures/fake-claude.mjs" } });
    await bare.engine.status();
    expect(bare.calls[0].command).toBe("claude");
  });
});

describe("ask: the Claude route", () => {
  it("runs `claude -p --output-format json` with the prompt on stdin and the captures folder as working directory", async () => {
    const h = harness();
    await h.engine.ask({ prompt: "What is open here?", imagePath: SHOT });
    const run = h.calls.find((c) => c.args.includes("-p"))!;
    expect(run, "a call with -p").toBeTruthy();
    expect(run.command).toBe("claude");
    expect(run.args).toContain("-p");
    expect(run.args[run.args.indexOf("--output-format") + 1]).toBe("json");
    expect(run.args[run.args.indexOf("--allowedTools") + 1]).toBe("Read");
    expect(run.cwd).toBe(CAPTURES);
    expect(run.args.join(" ")).not.toContain("What is open here?");
    expect(run.stdin).toContain("What is open here?");
    expect(run.stdin).toContain(SHOT);
    for (const word of ["answer", "seen", "assumed"]) expect(run.stdin).toContain(word);
    expect(run.closed).toBe(true);
    expect(run.killed).toBe(false);
  });

  it("without an image the prompt still goes on stdin and no path is mentioned", async () => {
    const h = harness();
    await h.engine.ask({ prompt: "Hello?" });
    const run = h.calls.find((c) => c.args.includes("-p"))!;
    expect(run.stdin).toContain("Hello?");
    expect(run.stdin).not.toContain(CAPTURES);
  });

  it("parses the JSON answer into answer / seen / assumed", async () => {
    const h = harness();
    expect(await h.engine.ask({ prompt: "q", imagePath: SHOT })).toEqual(RECORDED);
  });

  it("tolerates a ```json fence around the model's JSON (A)", async () => {
    const fenced = "```json\n" + JSON.stringify(RECORDED) + "\n```";
    const h = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: claudeResult(fenced) }) });
    expect(await h.engine.ask({ prompt: "q" })).toEqual(RECORDED);
  });

  it("non-JSON text is the answer, with empty lists", async () => {
    const h = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: claudeResult("  It is a ladder rung.  ") }) });
    expect(await h.engine.ask({ prompt: "q" })).toEqual({ answer: "It is a ladder rung.", seen: [], assumed: [] });
  });

  it("JSON without an answer string is shown as the text; seen/assumed that are not string lists are dropped", async () => {
    const noAnswer = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: claudeResult('{"note":"x"}') }) });
    expect(await noAnswer.engine.ask({ prompt: "q" })).toEqual({ answer: '{"note":"x"}', seen: [], assumed: [] });
    const odd = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: claudeResult('{"answer":"a","seen":"x","assumed":["b",3]}') }) });
    expect(await odd.engine.ask({ prompt: "q" })).toEqual({ answer: "a", seen: [], assumed: ["b"] });
  });

  it("stdout that is not Claude's JSON wrapper is the text itself", async () => {
    const h = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: "plain words\n" }) });
    expect(await h.engine.ask({ prompt: "q" })).toEqual({ answer: "plain words", seen: [], assumed: [] });
  });

  it("a Netting host that is unreachable does not stop the Claude route", async () => {
    const h = harness({ settings: { nettingHost: "http://netting.test", claudePath: "" } });
    expect((await h.engine.ask({ prompt: "q" })).answer).toBe(RECORDED.answer);
  });
});

describe("ask: the Claude route's errors, in plain words", () => {
  const failing = (b: Behaviour) => harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : b) });

  it("over the limit: the result text names a limit", async () => {
    const h = failing({ code: 1, stdout: claudeResult("5-hour limit reached ∙ resets 3pm", { is_error: true }) });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(/over the limit/);
  });

  it("over the limit also when the limit is named on stderr", async () => {
    const h = failing({ code: 1, stderr: "Claude AI usage limit reached\n" });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(/over the limit/);
  });

  it("is_error with exit 0 is an error too", async () => {
    const h = failing({ code: 0, stdout: claudeResult("Usage limit reached", { is_error: true }) });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(/over the limit/);
  });

  it("any other failure names Claude Code and the first line of what it said, never a bare exit code", async () => {
    const h = failing({ code: 2, stderr: "something broke\nstack line\n" });
    const e = await h.engine.ask({ prompt: "q" }).catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toContain("Claude Code");
    expect((e as Error).message).toContain("something broke");
    expect((e as Error).message).not.toContain("stack line");
  });

  it("the program disappearing after the status check -> not found message", async () => {
    const h = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { error: { code: "ENOENT", message: "spawn claude ENOENT" } }) });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(/Claude Code was not found/);
  });

  it("60 s timeout: the child is killed and the message says 60 seconds", async () => {
    const h = harness({ spawn: (c) => (c.args[0] === "auth" ? { code: 0 } : { hang: true }) });
    const p = h.engine.ask({ prompt: "q" });
    const settled = p.catch((e: Error) => e);
    await h.waitFor(() => h.timers.some((t) => t.ms === CLAUDE_TIMEOUT_MS && t.live));
    const run = h.calls.find((c) => c.args.includes("-p"))!;
    expect(run.killed).toBe(false);
    h.fire(CLAUDE_TIMEOUT_MS);
    const e = (await settled) as Error;
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toMatch(/60 seconds/);
    expect(run.killed).toBe(true);
  });

  it("an answer that arrives in time clears the 60 s timer", async () => {
    const h = harness();
    await h.engine.ask({ prompt: "q" });
    expect(h.timers.filter((t) => t.ms === CLAUDE_TIMEOUT_MS && t.live)).toHaveLength(0);
  });
});

describe("ask: when the PC is signed out or the program is missing", () => {
  it("off: the chat's message, exactly; nothing is run but the status check", async () => {
    const h = harness({ spawn: () => ({ code: 1 }) });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(AI_OFF_MESSAGE);
    expect(h.calls.every((c) => c.args[0] === "auth")).toBe(true);
  });
});

describe("ask: image paths stay inside the captures folder", () => {
  it.each([
    ["an unrelated file", "/etc/passwd"],
    ["a ../ escape", `${CAPTURES}/../secret.png`],
    ["a sibling folder with the same prefix", `${CAPTURES}-evil/snap.png`],
    ["a relative path", "snap.png"],
    ["the folder itself", CAPTURES],
  ])("refuses %s", async (_n, imagePath) => {
    const h = harness({ settings: { nettingHost: "http://netting.test", claudePath: "" }, fetch: nettingFetch(ndjson("x")) });
    await expect(h.engine.ask({ prompt: "q", imagePath })).rejects.toThrow(/captures folder/);
    expect(h.fetches.filter((f) => f.init.method === "POST")).toHaveLength(0);
    expect(h.calls.filter((c) => c.args.includes("-p"))).toHaveLength(0);
  });

  it("refuses on the Claude route too, with nothing started but at most the status check", async () => {
    const h = harness();
    await expect(h.engine.ask({ prompt: "q", imagePath: "/etc/passwd" })).rejects.toThrow(/captures folder/);
    expect(h.calls.filter((c) => c.args.includes("-p"))).toHaveLength(0);
  });

  it("accepts a file inside it, in a subfolder too", async () => {
    const h = harness();
    await expect(h.engine.ask({ prompt: "q", imagePath: `${CAPTURES}/sub/a.png` })).resolves.toBeTruthy();
  });

  it("an empty question is refused with a message about the question", async () => {
    const h = harness();
    await expect(h.engine.ask({ prompt: "   " })).rejects.toThrow(/question/);
    await expect(h.engine.ask({ prompt: 5 as unknown as string })).rejects.toThrow(/question/);
  });
});

describe("ask: the Netting route (a stub: fake server)", () => {
  const settings = { nettingHost: "http://netting.test:8080", claudePath: "" };

  it("POSTs /v1/ai/run with exactly { action, input: { prompt, images }, stream: true } and joins the streamed text", async () => {
    const full = JSON.stringify(RECORDED);
    const h = harness({ settings, fetch: nettingFetch(ndjson(full.slice(0, 20), full.slice(20, 55), full.slice(55))) });
    const out = await h.engine.ask({ prompt: "What is open?", imagePath: SHOT });
    expect(out).toEqual(RECORDED);
    const post = h.fetches.find((f) => f.init.method === "POST")!;
    expect(post.url).toBe("http://netting.test:8080/v1/ai/run");
    expect(post.init.headers).toMatchObject({ "content-type": "application/json" });
    expect(JSON.parse(post.init.body!)).toEqual({ action: "frag.ask", input: { prompt: "What is open?", images: [SHOT] }, stream: true });
    expect(h.calls).toHaveLength(0);
  });

  it("images is an empty list without a shot; blank lines and lines without text are ignored; plain text is the answer", async () => {
    const body = `\n${JSON.stringify({ text: "Hello " })}\n\n${JSON.stringify({ event: "ping" })}\n${JSON.stringify({ text: "there." })}\n`;
    const h = harness({ settings, fetch: nettingFetch(body) });
    expect(await h.engine.ask({ prompt: "hi" })).toEqual({ answer: "Hello there.", seen: [], assumed: [] });
    expect(JSON.parse(h.fetches.find((f) => f.init.method === "POST")!.init.body!).input.images).toEqual([]);
  });

  it("a host error (HTTP 500) is a plain message naming the Netting host and the number", async () => {
    const fetch: EngineDeps["fetch"] = async (url) => (url.endsWith("/v1/health") ? ok("{}") : { ok: false, status: 500, text: async () => "oops" });
    const h = harness({ settings, fetch });
    const e = (await h.engine.ask({ prompt: "q" }).catch((x: Error) => x)) as Error;
    expect(e.message).toContain("Netting host");
    expect(e.message).toContain("500");
  });

  it("a thrown fetch while asking is the same kind of message", async () => {
    let n = 0;
    const fetch: EngineDeps["fetch"] = async (url) => {
      if (url.endsWith("/v1/health")) return ok("{}");
      n++;
      throw new Error("socket hang up");
    };
    const h = harness({ settings, fetch });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(/Netting host/);
    expect(n).toBe(1);
  });
});
