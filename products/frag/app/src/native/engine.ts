// T4: the Engine adapter (SPEC.md "Engine", D1 Grant 2026-12-12; contract (A): ../../ISSUES.md 3). Main process.
// All AI goes through Netting core; with no Netting host reachable Frag asks Claude directly through the Claude Code CLI
// on this PC, when it is signed in; otherwise AI is off. Nothing here imports Electron or Node: main.cjs passes in fetch,
// a spawn wrapper over node:child_process, the environment, path and timers, so engine.test.ts runs with fakes only.

export const NETTING_HEALTH_TIMEOUT_MS = 2000;
export const CLAUDE_TIMEOUT_MS = 60000;
/** How long `claude auth status` may take before the PC counts as not connected (A). */
export const AUTH_STATUS_TIMEOUT_MS = 10000;
export const AI_OFF_MESSAGE = "AI is off: no Netting host is reachable and this PC is not connected to Claude.";
/** The detail of the browser build, which has no engine at all. */
export const BROWSER_OFF_DETAIL = "AI off in the browser";

export type EngineRoute = "netting" | "claude" | "off";
export interface EngineStatus {
  route: EngineRoute;
  detail: string;
}
export interface AskRequest {
  prompt: string;
  /** A shot saved in `<user data>/Local/captures/`; any other path is refused. */
  imagePath?: string;
}
export interface Answer {
  answer: string;
  seen: string[];
  assumed: string[];
}

export interface Engine {
  /** Checks afresh on every call; never rejects. */
  status(): Promise<EngineStatus>;
  /** Rejects with a plain-language Error when it cannot answer. */
  ask(req: AskRequest): Promise<Answer>;
}

export interface FetchLike {
  (url: string, init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string; signal?: unknown }): Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
}

export interface ChildLike {
  writeStdin(text: string): void;
  closeStdin(): void;
  onStdout(cb: (chunk: string) => void): void;
  onStderr(cb: (chunk: string) => void): void;
  /** Fired once, after the output. */
  onExit(cb: (code: number | null) => void): void;
  /** A spawn failure; code "ENOENT" = no such program. */
  onError(cb: (err: { code?: string; message: string }) => void): void;
  kill(): void;
}

export interface EngineDeps {
  /** Read on every call: Settings nettingHost and claudePath ("" = none). */
  settings: () => { nettingHost: string; claudePath: string };
  fetch: FetchLike;
  spawn: (command: string, args: string[], options: { cwd: string; env: Record<string, string | undefined> }) => ChildLike;
  /** process.env */
  env: Record<string, string | undefined>;
  /** app.isPackaged: a packaged app ignores FRAG_CLAUDE_BIN. */
  isPackaged: boolean;
  /** <user data>/Local/captures */
  capturesDir: string;
  path: { resolve(...p: string[]): string; relative(from: string, to: string): string; isAbsolute(p: string): boolean; sep: string };
  timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
}

/** The arguments of a question to Claude Code: print mode, JSON out, read-only tools (A). */
export const CLAUDE_ASK_ARGS = ["-p", "--output-format", "json", "--allowedTools", "Read"];

/** A Netting host as a base URL: trimmed, no trailing "/", "http://" when there is no scheme (A). "" = none. */
export function nettingBase(host: string): string {
  const h = (typeof host === "string" ? host : "").trim().replace(/\/+$/, "");
  if (!h) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(h) ? h : `http://${h}`;
}

/** The Claude Code program: FRAG_CLAUDE_BIN (tests only, never in a packaged app), else Settings claudePath, else `claude` on PATH. */
export function claudeProgram(deps: Pick<EngineDeps, "env" | "isPackaged" | "settings">): string {
  const fromEnv = deps.isPackaged ? "" : (deps.env.FRAG_CLAUDE_BIN ?? "").trim();
  if (fromEnv) return fromEnv;
  const fromSettings = (deps.settings().claudePath ?? "").trim();
  return fromSettings || "claude";
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The model's reply as { answer, seen, assumed }; anything that is not that JSON is the answer itself (SPEC "Answer shape"). */
export function parseAnswer(text: string): Answer {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/i.exec(trimmed);
  const body = fenced ? fenced[1].trim() : trimmed;
  try {
    const v: unknown = JSON.parse(body);
    if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { answer?: unknown }).answer === "string") {
      const o = v as { answer: string; seen?: unknown; assumed?: unknown };
      return { answer: o.answer, seen: strings(o.seen), assumed: strings(o.assumed) };
    }
  } catch {
    /* not JSON: the text is the answer */
  }
  return { answer: trimmed, seen: [], assumed: [] };
}

/** The joined `text` of a newline-delimited JSON stream (Netting core's Draft reply, A). */
export function joinStream(body: string): string {
  let out = "";
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const v: unknown = JSON.parse(line);
      if (v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string") out += (v as { text: string }).text;
    } catch {
      /* not a chunk */
    }
  }
  return out;
}

const firstLine = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l) ?? "";

/** The text a question to Claude goes with, on stdin. */
export function claudeStdin(prompt: string, imagePath?: string): string {
  const parts = [prompt.trim(), ""];
  if (imagePath) parts.push(`The image to look at is the file ${imagePath}. Open it with the Read tool before you answer.`, "");
  parts.push(
    'Reply with only a JSON object, no other text: {"answer": "<your answer in plain words, at most 3 sentences>", "seen": ["<what you saw that the answer rests on>"], "assumed": ["<what you assumed>"]}.',
  );
  return parts.join("\n");
}

type ClaudeState = { kind: "signed-in" } | { kind: "missing" } | { kind: "signed-out" } | { kind: "broken"; why: string };
interface Check extends EngineStatus {
  base: string;
  program: string;
}

export function createEngine(deps: EngineDeps): Engine {
  const { timers } = deps;

  /** Run `p` against a timer of `ms`; the value is `fallback` when the timer wins. The timer is always cleared. */
  const race = <T>(p: Promise<T>, ms: number, onTimeout: () => T): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      let done = false;
      const handle = timers.setTimeout(() => {
        if (done) return;
        done = true;
        try {
          resolve(onTimeout());
        } catch (e) {
          reject(e);
        }
      }, ms);
      p.then(
        (v) => {
          if (done) return;
          done = true;
          timers.clearTimeout(handle);
          resolve(v);
        },
        (e: unknown) => {
          if (done) return;
          done = true;
          timers.clearTimeout(handle);
          reject(e);
        },
      );
    });

  const abortable = () => (typeof AbortController === "function" ? new AbortController() : null);

  const nettingHealthy = async (base: string): Promise<boolean> => {
    const ctl = abortable();
    try {
      const res = await race(
        deps.fetch(`${base}/v1/health`, { method: "GET", signal: ctl?.signal }),
        NETTING_HEALTH_TIMEOUT_MS,
        () => {
          ctl?.abort();
          return null;
        },
      );
      return !!res && res.ok;
    } catch {
      return false;
    }
  };

  const claudeState = (program: string): Promise<ClaudeState> =>
    new Promise<ClaudeState>((resolve) => {
      let done = false;
      let child: ChildLike | null = null;
      const finish = (s: ClaudeState) => {
        if (done) return;
        done = true;
        timers.clearTimeout(handle);
        resolve(s);
      };
      const handle = timers.setTimeout(() => {
        try {
          child?.kill();
        } catch {
          /* already gone */
        }
        finish({ kind: "broken", why: "did not answer" });
      }, AUTH_STATUS_TIMEOUT_MS);
      try {
        child = deps.spawn(program, ["auth", "status"], { cwd: deps.capturesDir, env: deps.env });
        child.onStdout(() => undefined);
        child.onStderr(() => undefined);
        child.onError((e) => finish(e?.code === "ENOENT" ? { kind: "missing" } : { kind: "broken", why: e?.message ?? "could not start" }));
        child.onExit((code) => finish(code === 0 ? { kind: "signed-in" } : { kind: "signed-out" }));
      } catch (e) {
        finish({ kind: "broken", why: e instanceof Error ? e.message : String(e) });
      }
    });

  const check = async (): Promise<Check> => {
    let base = "";
    let program = "claude";
    try {
      const s = deps.settings();
      base = nettingBase(s.nettingHost);
      program = claudeProgram(deps);
    } catch {
      /* unreadable settings: no Netting host, `claude` on PATH */
    }
    const reasons: string[] = [];
    if (!base) reasons.push("no Netting host");
    else if (await nettingHealthy(base)) return { route: "netting", detail: `Netting core (${base})`, base, program };
    else reasons.push(`the Netting host ${base} is not reachable`);
    const state = await claudeState(program);
    if (state.kind === "signed-in") return { route: "claude", detail: `Claude Code (${program})`, base, program };
    if (state.kind === "missing") reasons.push(`Claude Code not found (${program})`);
    else if (state.kind === "signed-out") reasons.push("Claude Code is not signed in on this PC");
    else reasons.push(`Claude Code could not be checked (${state.why})`);
    return { route: "off", detail: `AI off: ${reasons.join("; ")}`, base, program };
  };

  const insideCaptures = (p: unknown): boolean => {
    if (typeof p !== "string" || !p || !deps.path.isAbsolute(p)) return false;
    const root = deps.path.resolve(deps.capturesDir);
    const rel = deps.path.relative(root, deps.path.resolve(p));
    return !!rel && !rel.startsWith("..") && !deps.path.isAbsolute(rel);
  };

  const askNetting = async (base: string, prompt: string, imagePath?: string): Promise<Answer> => {
    const body = JSON.stringify({ action: "frag.ask", input: { prompt, images: imagePath ? [imagePath] : [] }, stream: true });
    const ctl = abortable();
    let got: { r: Awaited<ReturnType<FetchLike>>; t: string } | null = null;
    let why = "";
    try {
      const run = async () => {
        const r = await deps.fetch(`${base}/v1/ai/run`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: ctl?.signal });
        return { r, t: r.ok ? await r.text() : "" };
      };
      got = await race(run(), CLAUDE_TIMEOUT_MS, () => {
        ctl?.abort();
        return null;
      });
      if (!got) why = "timeout";
    } catch (e) {
      why = (e instanceof Error ? e.message : String(e)) || "no answer";
    }
    if (!got && why === "timeout") throw new Error("The Netting host did not answer within 60 seconds. Try again.");
    if (!got) throw new Error(`The Netting host could not be reached (${why}). Check Netting host in Settings, then try again.`);
    const { r: res, t: text } = got;
    if (!res.ok) throw new Error(`The Netting host answered with an error (HTTP ${res.status}). Try again, or check Netting host in Settings.`);
    return parseAnswer(joinStream(text));
  };

  const askClaude = (program: string, prompt: string, imagePath?: string): Promise<Answer> =>
    new Promise<Answer>((resolve, reject) => {
      let done = false;
      let out = "";
      let err = "";
      let child: ChildLike | null = null;
      const fail = (message: string) => {
        if (done) return;
        done = true;
        timers.clearTimeout(handle);
        reject(new Error(message));
      };
      const handle = timers.setTimeout(() => {
        if (done) return;
        done = true;
        try {
          child?.kill();
        } catch {
          /* already gone */
        }
        reject(new Error("Claude Code did not answer within 60 seconds, so Frag stopped it. Try again."));
      }, CLAUDE_TIMEOUT_MS);
      const exit = (code: number | null) => {
        if (done) return;
        done = true;
        timers.clearTimeout(handle);
        let text = out.trim();
        let isError = false;
        try {
          const v: unknown = JSON.parse(out.trim());
          if (v && typeof v === "object" && !Array.isArray(v) && ("result" in v || (v as { type?: unknown }).type === "result")) {
            const w = v as { result?: unknown; is_error?: unknown };
            text = typeof w.result === "string" ? w.result : "";
            isError = w.is_error === true;
          }
        } catch {
          /* not Claude Code's JSON wrapper: the stdout is the text */
        }
        if (code === 0 && !isError) return resolve(parseAnswer(text));
        const said = `${out}\n${err}`;
        if (/limit/i.test(said)) return reject(new Error(`Claude is over the limit for now${firstLine(text) ? ` (${firstLine(text)})` : ""}. Try again later.`));
        if (/not (logged|signed) in|please (log|sign) in|\/login/i.test(said)) return reject(new Error("Claude Code is not signed in on this PC. Run claude and sign in, then try again."));
        const line = firstLine(err) || firstLine(text);
        reject(new Error(line ? `Claude Code could not answer: ${line}` : "Claude Code stopped without an answer. Try again."));
      };
      try {
        child = deps.spawn(program, [...CLAUDE_ASK_ARGS], { cwd: deps.capturesDir, env: deps.env });
        child.onStdout((c) => void (out += c));
        child.onStderr((c) => void (err += c));
        child.onError((e) =>
          fail(e?.code === "ENOENT" ? `Claude Code was not found (${program}). Install it, or set Claude Code path in Settings.` : `Claude Code could not start (${e?.message ?? "unknown error"}).`),
        );
        child.onExit(exit);
        child.writeStdin(claudeStdin(prompt, imagePath));
        child.closeStdin();
      } catch (e) {
        fail(`Claude Code could not start (${e instanceof Error ? e.message : String(e)}).`);
      }
    });

  return {
    async status() {
      try {
        const { route, detail } = await check();
        return { route, detail };
      } catch (e) {
        return { route: "off", detail: `AI off: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
    async ask(req) {
      const r = (req && typeof req === "object" ? req : {}) as { prompt?: unknown; imagePath?: unknown };
      if (typeof r.prompt !== "string" || !r.prompt.trim()) throw new Error("Type a question first.");
      const imagePath = r.imagePath === undefined || r.imagePath === null ? undefined : r.imagePath;
      if (imagePath !== undefined && !insideCaptures(imagePath)) throw new Error("Frag only sends shots saved in its captures folder. Take the shot again.");
      const img = imagePath as string | undefined;
      const c = await check();
      if (c.route === "off") throw new Error(AI_OFF_MESSAGE);
      if (c.route === "netting") return askNetting(c.base, r.prompt, img);
      return askClaude(c.program, r.prompt, img);
    },
  };
}
