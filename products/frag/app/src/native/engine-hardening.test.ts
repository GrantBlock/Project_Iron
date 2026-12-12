// T4 review round 1 (Hrongar): hardening of the Engine adapter beyond Lydia's engine.test.ts — containment with real
// symlinks, control characters, the refused tools, kill escalation, Windows cmd handling, status reuse, caps — and the
// shell's status race and the photo note. No real `claude` runs and no socket is opened.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { PHOTO_NOT_SENT } from "../shell/Shell";
import {
  AUTH_STATUS_TIMEOUT_MS,
  CLAUDE_TIMEOUT_MS,
  CMD_NOT_STARTED,
  createEngine,
  KILL_GRACE_MS,
  OUTPUT_CAP,
  PROMPT_CAP,
  STATUS_REUSE_MS,
  windowsSpawnPlan,
  type ChildLike,
  type EngineDeps,
} from "./engine";

const RECORDED = { answer: "ok", seen: [], assumed: [] };
const wrap = (text: string, extra: Record<string, unknown> = {}) => JSON.stringify({ type: "result", is_error: false, result: text, ...extra });

interface Run {
  command: string;
  args: string[];
  stdin: string;
  signals: (string | undefined)[];
}
type Behaviour = { code?: number; stdout?: string; stderr?: string; hang?: boolean; throws?: { code: string } };

function rig(over: Partial<EngineDeps> & { behave?: (r: Run) => Behaviour; capturesDir?: string } = {}) {
  const runs: Run[] = [];
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  let clock = 1_000_000;
  const settings = { nettingHost: "", claudePath: "" };
  const behave = over.behave ?? ((r: Run): Behaviour => (r.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: wrap(JSON.stringify(RECORDED)) }));
  const deps: EngineDeps = {
    settings: () => settings,
    fetch: async () => {
      throw new Error("no network in tests");
    },
    spawn: (command, args) => {
      const run: Run = { command, args, stdin: "", signals: [] };
      runs.push(run);
      const b = behave(run);
      if (b.throws) throw Object.assign(new Error("spawn EINVAL"), b.throws);
      const cb: { out?: (s: string) => void; err?: (s: string) => void; exit?: (c: number | null) => void } = {};
      setTimeout(() => {
        if (b.hang) return;
        if (b.stdout) cb.out?.(b.stdout);
        if (b.stderr) cb.err?.(b.stderr);
        cb.exit?.(b.code ?? 0);
      }, 2);
      const child: ChildLike = {
        pid: 4242,
        writeStdin: (t) => void (run.stdin += t),
        closeStdin: () => undefined,
        onStdout: (f) => void (cb.out = f),
        onStderr: (f) => void (cb.err = f),
        onExit: (f) => void (cb.exit = f),
        onError: () => undefined,
        kill: (sig) => void run.signals.push(sig),
      };
      return child;
    },
    env: {},
    isPackaged: false,
    capturesDir: over.capturesDir ?? "/ud/Local/captures",
    path,
    timers: {
      setTimeout: (fn, ms) => {
        const t = { fn, ms, live: true };
        timers.push(t);
        return t;
      },
      clearTimeout: (h) => void ((h as { live: boolean }).live = false),
    },
    now: () => clock,
    ...over,
  };
  const fire = (ms: number) => {
    for (const t of timers.filter((x) => x.live && x.ms === ms)) {
      t.live = false;
      t.fn();
    }
  };
  const waitTimer = async (ms: number) => {
    for (let i = 0; i < 200 && !timers.some((t) => t.live && t.ms === ms); i++) await new Promise((r) => setTimeout(r, 2));
    expect(timers.some((t) => t.live && t.ms === ms)).toBe(true);
  };
  return { engine: createEngine(deps), runs, settings, fire, waitTimer, tick: (ms: number) => void (clock += ms) };
}

const asks = (runs: Run[]) => runs.filter((r) => r.args.includes("-p"));
const auths = (runs: Run[]) => runs.filter((r) => r.args[0] === "auth");

describe("containment with the real file system", () => {
  let home = "";
  const make = () => {
    home = realpathSync(mkdtempSync(path.join(tmpdir(), "frag-engine-")));
    const captures = path.join(home, "Local", "captures");
    mkdirSync(path.join(captures, "sub"), { recursive: true });
    writeFileSync(path.join(captures, "shot.png"), "png");
    writeFileSync(path.join(captures, "sub", "b.png"), "png");
    writeFileSync(path.join(home, "secret.txt"), "secret");
    symlinkSync(path.join(home, "secret.txt"), path.join(captures, "link.png"));
    symlinkSync(home, path.join(captures, "dirlink"));
    return captures;
  };
  afterEach(() => {
    if (home) rmSync(home, { recursive: true, force: true });
    home = "";
  });
  const fsRig = (captures: string) => rig({ capturesDir: captures, realpath: (p) => realpathSync(p), stat: (p) => statSync(p) });

  it("a regular file inside (and in a subfolder) is sent", async () => {
    const c = make();
    const h = fsRig(c);
    await expect(h.engine.ask({ prompt: "q", imagePath: path.join(c, "shot.png") })).resolves.toEqual(RECORDED);
    await expect(h.engine.ask({ prompt: "q", imagePath: path.join(c, "sub", "b.png") })).resolves.toEqual(RECORDED);
  });

  it.each([
    ["a symlink inside captures that points outside", (c: string) => path.join(c, "link.png")],
    ["a file reached through a symlinked folder", (c: string) => path.join(c, "dirlink", "secret.txt")],
    ["a folder inside captures (not a file)", (c: string) => path.join(c, "sub")],
  ])("refuses %s, and starts nothing", async (_n, pick) => {
    const c = make();
    const h = fsRig(c);
    await expect(h.engine.ask({ prompt: "q", imagePath: pick(c) })).rejects.toThrow(/captures folder/);
    expect(h.runs).toHaveLength(0);
  });

  it("a missing file is refused in plain words", async () => {
    const c = make();
    const h = fsRig(c);
    await expect(h.engine.ask({ prompt: "q", imagePath: path.join(c, "gone.png") })).rejects.toThrow(/could not find that shot/);
    expect(h.runs).toHaveLength(0);
  });

  it("a name that starts with two dots but stays inside is fine", async () => {
    const c = make();
    writeFileSync(path.join(c, "..odd.png"), "png");
    const h = fsRig(c);
    await expect(h.engine.ask({ prompt: "q", imagePath: path.join(c, "..odd.png") })).resolves.toEqual(RECORDED);
  });
});

describe("image paths, prompt and arguments", () => {
  it.each(["/ud/Local/captures/a\n.png", "/ud/Local/captures/a\r.png", "/ud/Local/captures/a\0.png"])("refuses control characters (%j)", async (p) => {
    const h = rig();
    await expect(h.engine.ask({ prompt: "q", imagePath: p })).rejects.toThrow(/captures folder/);
    expect(h.runs).toHaveLength(0);
  });

  it("the path is JSON-quoted in the prompt, which says only that file may be read", async () => {
    const h = rig();
    const p = '/ud/Local/captures/say "hi".png';
    await h.engine.ask({ prompt: "q", imagePath: p });
    const stdin = asks(h.runs)[0].stdin;
    expect(stdin).toContain(JSON.stringify(p));
    expect(stdin).toMatch(/read only that one file/);
  });

  it("Read is allowed and every write, run and web tool is refused", async () => {
    const h = rig();
    await h.engine.ask({ prompt: "q" });
    const args = asks(h.runs)[0].args;
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("Read");
    const i = args.indexOf("--disallowedTools");
    expect(args.slice(i + 1)).toEqual(["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch"]);
  });

  it("a question over the cap is refused in plain words, before anything runs", async () => {
    const h = rig();
    await expect(h.engine.ask({ prompt: "x".repeat(PROMPT_CAP + 1) })).rejects.toThrow(/question is too long/);
    expect(h.runs).toHaveLength(0);
    await expect(h.engine.ask({ prompt: "x".repeat(PROMPT_CAP) })).resolves.toBeTruthy();
  });
});

describe("failed runs: what counts as a limit or a sign-out", () => {
  it("'limit' in plain stdout of a failed run is not 'over the limit'", async () => {
    const h = rig({ behave: (r) => (r.args[0] === "auth" ? { code: 0 } : { code: 3, stdout: "rate limit of the disk\n", stderr: "broke\n" }) });
    const e = (await h.engine.ask({ prompt: "q" }).catch((x: Error) => x)) as Error;
    expect(e.message).not.toMatch(/over the limit/);
    expect(e.message).toContain("broke");
  });

  it("a signed-out run says so", async () => {
    const h = rig({ behave: (r) => (r.args[0] === "auth" ? { code: 0 } : { code: 1, stderr: "Invalid API key · Please run /login\n" }) });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(/not signed in/);
  });

  it("stdout beyond the 1 MB cap is dropped (the answer is not parsed from it)", async () => {
    const big = wrap("y".repeat(OUTPUT_CAP));
    const h = rig({ behave: (r) => (r.args[0] === "auth" ? { code: 0 } : { code: 0, stdout: big }) });
    const out = await h.engine.ask({ prompt: "q" });
    expect(out.answer.length).toBeLessThanOrEqual(OUTPUT_CAP);
  });
});

describe("timeouts end the child", () => {
  const hanging = (over: Partial<EngineDeps> = {}) => rig({ ...over, behave: (r) => (r.args[0] === "auth" ? { code: 0 } : { hang: true }) });

  it("POSIX: SIGTERM at 60 s, then SIGKILL after the grace when it has not exited", async () => {
    const h = hanging({ platform: "linux" });
    const p = h.engine.ask({ prompt: "q" }).catch((e: Error) => e);
    await h.waitTimer(CLAUDE_TIMEOUT_MS);
    h.fire(CLAUDE_TIMEOUT_MS);
    expect(((await p) as Error).message).toMatch(/60 seconds/);
    const run = asks(h.runs)[0];
    expect(run.signals).toEqual(["SIGTERM"]);
    h.fire(KILL_GRACE_MS);
    expect(run.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("Windows: the whole tree is ended with killTree(pid)", async () => {
    const killTree = vi.fn();
    const h = hanging({ platform: "win32", killTree });
    const p = h.engine.ask({ prompt: "q" }).catch((e: Error) => e);
    await h.waitTimer(CLAUDE_TIMEOUT_MS);
    h.fire(CLAUDE_TIMEOUT_MS);
    await p;
    expect(killTree).toHaveBeenCalledWith(4242);
    expect(asks(h.runs)[0].signals).toEqual([]);
  });

  it("a hanging `auth status` is ended too, and reads as AI off", async () => {
    const h = rig({ platform: "linux", behave: () => ({ hang: true }) });
    const p = h.engine.status();
    await h.waitTimer(AUTH_STATUS_TIMEOUT_MS);
    h.fire(AUTH_STATUS_TIMEOUT_MS);
    expect((await p).route).toBe("off");
    expect(auths(h.runs)[0].signals).toEqual(["SIGTERM"]);
    h.fire(KILL_GRACE_MS);
    expect(auths(h.runs)[0].signals).toEqual(["SIGTERM", "SIGKILL"]);
  });
});

describe("Windows command handling", () => {
  const join = path.win32.join;
  const env = { PATH: "C:\\npm;C:\\bin", ComSpec: "C:\\Windows\\System32\\cmd.exe" };

  it("a bare claude prefers claude.exe on PATH", () => {
    const has = new Set(["C:\\npm\\claude.cmd", "C:\\bin\\claude.exe"]);
    expect(windowsSpawnPlan("claude", ["auth", "status"], env, (p) => has.has(p), join)).toEqual({ file: "C:\\bin\\claude.exe", args: ["auth", "status"], verbatim: false });
  });

  it("only claude.cmd: cmd.exe /d /s /c with a fixed quoted line", () => {
    const has = new Set(["C:\\npm\\claude.cmd"]);
    expect(windowsSpawnPlan("claude", ["-p", "--output-format", "json"], env, (p) => has.has(p), join)).toEqual({
      file: env.ComSpec,
      args: ["/d", "/s", "/c", '""C:\\npm\\claude.cmd" -p --output-format json"'],
      verbatim: true,
    });
  });

  it("a .cmd path cmd.exe could misread is refused (EINVAL)", () => {
    expect(windowsSpawnPlan("C:\\a&b\\claude.cmd", ["-p"], env, () => true, join)).toEqual({ error: "EINVAL" });
    expect(windowsSpawnPlan("C:\\%x%\\claude.bat", ["-p"], env, () => true, join)).toEqual({ error: "EINVAL" });
  });

  it("an .exe path is run as it is", () => {
    expect(windowsSpawnPlan("D:\\Tools\\claude.exe", ["-p"], env, () => false, join)).toEqual({ file: "D:\\Tools\\claude.exe", args: ["-p"], verbatim: false });
  });

  it("EINVAL from spawn is a plain message pointing Claude Code path at claude.exe", async () => {
    const h = rig({ behave: (r) => (r.args[0] === "auth" ? { code: 0 } : { throws: { code: "EINVAL" } }) });
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow(CMD_NOT_STARTED);
    const off = rig({ behave: () => ({ throws: { code: "EINVAL" } }) });
    expect((await off.engine.status()).detail).toContain("claude.exe");
  });
});

describe("ask() reuses a recent status", () => {
  it("within 60 s of status() no new check is made", async () => {
    const h = rig();
    await h.engine.status();
    h.tick(STATUS_REUSE_MS - 1);
    await h.engine.ask({ prompt: "q" });
    expect(auths(h.runs)).toHaveLength(1);
  });

  it("after 60 s it checks again", async () => {
    const h = rig();
    await h.engine.status();
    h.tick(STATUS_REUSE_MS);
    await h.engine.ask({ prompt: "q" });
    expect(auths(h.runs)).toHaveLength(2);
  });

  it("after a failed ask it checks again", async () => {
    let fail = true;
    const h = rig({ behave: (r) => (r.args[0] === "auth" ? { code: 0 } : fail ? { code: 2, stderr: "x\n" } : { code: 0, stdout: wrap("fine") }) });
    await h.engine.status();
    await expect(h.engine.ask({ prompt: "q" })).rejects.toThrow();
    fail = false;
    await h.engine.ask({ prompt: "q" });
    expect(auths(h.runs)).toHaveLength(2);
  });

  it("a changed Claude Code path checks again", async () => {
    const h = rig();
    await h.engine.status();
    h.settings.claudePath = "/other/claude";
    await h.engine.ask({ prompt: "q" });
    expect(auths(h.runs).map((r) => r.command)).toEqual(["claude", "/other/claude"]);
  });

  it("an off status is never reused", async () => {
    let signedIn = false;
    const h = rig({ behave: (r) => (r.args[0] === "auth" ? { code: signedIn ? 0 : 1 } : { code: 0, stdout: wrap("fine") }) });
    expect((await h.engine.status()).route).toBe("off");
    signedIn = true;
    await expect(h.engine.ask({ prompt: "q" })).resolves.toMatchObject({ answer: "fine" });
  });
});

describe("the shell", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    delete (window as unknown as { frag?: unknown }).frag;
    vi.useRealTimers();
  });
  const SETTINGS = { mode: "host", port: 3700, host: "", nettingHost: "", claudePath: "" };

  it("only the latest status is shown: a slow older answer never overwrites a newer one", async () => {
    const resolvers: ((s: unknown) => void)[] = [];
    (window as unknown as { frag: unknown }).frag = {
      settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
      snap: { take: vi.fn(), onTaken: () => () => undefined },
      engine: { status: () => new Promise((r) => resolvers.push(r)), ask: vi.fn() },
    };
    render(createElement(App));
    await waitFor(() => expect(resolvers).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.change(screen.getByLabelText("Claude Code path"), { target: { value: "x" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    await act(async () => resolvers[1]({ route: "claude", detail: "new" }));
    await act(async () => resolvers[0]({ route: "off", detail: "old" }));
    expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)");
  });

  it("the 60 s tick is skipped while a check is still running", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const status = vi.fn(() => new Promise(() => {}));
    (window as unknown as { frag: unknown }).frag = {
      settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
      snap: { take: vi.fn(), onTaken: () => () => undefined },
      engine: { status, ask: vi.fn() },
    };
    render(createElement(App));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000);
    });
    expect(status).toHaveBeenCalledTimes(1);
  });

  it("a photo is not sent to the engine, and the question says so", async () => {
    const ask = vi.fn(async (...args: unknown[]) => (void args, { answer: "fine", seen: [], assumed: [] }));
    (window as unknown as { frag: unknown }).frag = {
      settings: { get: async () => SETTINGS, save: async (s: unknown) => s },
      snap: { take: vi.fn(), onTaken: () => () => undefined },
      engine: { status: async () => ({ route: "claude", detail: "d" }), ask },
    };
    const { container } = render(createElement(App));
    await waitFor(() => expect(screen.getByTestId("status-engine").textContent).toBe("Engine: Claude (this PC)"));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(["x"], "p.png", { type: "image/png" })] } });
    });
    await waitFor(() => expect(screen.getByTestId("sees").textContent).toMatch(/Photo/));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "What is it?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const chat = within(screen.getByRole("complementary", { name: "Chat" }));
    await chat.findByText("fine");
    expect(Object.keys(ask.mock.calls[0][0] as object)).toEqual(["prompt"]); // no imagePath for a photo (T5: the prompt is buildPrompt output, the question last)
    expect((ask.mock.calls[0][0] as { prompt: string }).prompt.trimEnd().endsWith("What is it?")).toBe(true);
    expect(chat.getByTestId("msg-note").textContent).toBe(PHOTO_NOT_SENT);
  });
});
