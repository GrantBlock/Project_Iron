// @vitest-environment node
// T6 acceptance (Lydia, written before the code): the `shatter` command, `bin/shatter.mjs` (SPEC "Architecture":
// `save-summary` and `pin` write into the inbox, no auth, no network, work when the app is closed; `open-port` and
// `sessions` ask the running app on 127.0.0.1:3601). Real child processes (`node bin/shatter.mjs`), temp folders, real
// HTTP on 127.0.0.1 with the T6 local server and the T6 host. Plain ESM, Node built-ins only (no new dependency).
//
// What the app must provide, in `bin/shatter.mjs`:
//   Environment (A): SHATTER_INBOX = the inbox folder (default `<home>/Shatter/inbox`, home = USERPROFILE, else HOME);
//     SHATTER_LOCAL_PORT = the local port (default 3601), always on 127.0.0.1.
//   Exit codes (A): 0 done; 1 failed (file unreadable or empty, the app answered with an error); 2 usage error (unknown
//     command or option, missing argument, bad port, not a ".md" for save-summary); 3 the app is not reachable
//     (`sessions`, `open-port`). Errors go to stderr, one line that names the problem; results go to stdout.
//   Help: `shatter --help`, `-h` and `help` print the usage to stdout, exit 0; it names the four commands and the
//     options. No arguments, or an unknown command: the usage on stderr, exit 2.
//   `save-summary --session <name> <file.md>`: writes `<inbox>/<name>__<basename of file>` with the file's bytes
//     (the router's prefix rule); written under a ".tmp" name and renamed, so the watcher never reads a part. Creates
//     the inbox if missing. Never touches the network. stdout names the file written.
//   `pin [--session <name>] <file or text>`: an existing ".md" file → `<inbox>/[<name>__]<basename>` whose content is a
//     front-matter block with `type: clip` (and `session: "<name>"` when given) followed by the file's text; an
//     existing ".png" or other image → copied unchanged under `[<name>__]<basename>`; anything else is the text to pin
//     → `<inbox>/[<name>__]pin-<timestamp>.md` with the same front-matter and the text as the body.
//   `sessions`: GET /sessions; one line per session on stdout: the name, then the state (tab-separated or spaces); no
//     session → one line "No sessions".
//   `open-port <node>:<port>`: POST /open-port { node, port }; 202 → exit 0 and a line on stdout; 4xx/5xx → exit 1,
//     the app's `error` text on stderr. A target that is not `<node>:<1-65535>` is a usage error (2), before any call.
//   Also exports (for these tests; the file's main only runs when it is the entry point):
//     parseArgs(argv: string[]): { command: "save-summary"; session: string; file: string }
//       | { command: "pin"; session: string | null; target: string }
//       | { command: "open-port"; node: string; port: number }
//       | { command: "sessions" } | { command: "help" } | { error: string }
import { spawn } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createClient } from "../client/index";
import { hashPassword } from "../host/access";
import { createHostServer } from "../host/server";
import { createStorage } from "../host/storage";
import { createInboxRouter, parseFrontMatter } from "../inbox/index";
import { createLocalServer } from "../local/index";

const appDir = fileURLToPath(new URL("../../../", import.meta.url));
const BIN = path.join(appDir, "bin", "shatter.mjs");
const fixtures = path.join(appDir, "tests", "fixtures", "inbox");
const SUMMARY = readFileSync(path.join(fixtures, "summary.md"), "utf8");
const PASSWORD = "t6-cli-password";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const tmp = (prefix: string) => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

type Run = { code: number | null; stdout: string; stderr: string };
function run(args: string[], env: Record<string, string> = {}, cwd?: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd, env: { ...process.env, ...env } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 15_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}
const listing = (dir: string) => (fs.existsSync(dir) ? readdirSync(dir).sort() : []);

type Parsed = Record<string, unknown>;
async function loadParseArgs(): Promise<(argv: string[]) => Parsed> {
  const mod = (await import(/* @vite-ignore */ pathToFileURL(BIN).href)) as { parseArgs: (argv: string[]) => Parsed };
  return mod.parseArgs;
}

describe("T6 shatter command: argument parsing", () => {
  it("parses save-summary, pin, open-port, sessions and help", async () => {
    const parse = await loadParseArgs();
    expect(parse(["save-summary", "--session", "Bracket review", "sum.md"])).toEqual({ command: "save-summary", session: "Bracket review", file: "sum.md" });
    expect(parse(["save-summary", "sum.md", "--session", "X"])).toEqual({ command: "save-summary", session: "X", file: "sum.md" });
    expect(parse(["save-summary", "--session=X", "sum.md"])).toEqual({ command: "save-summary", session: "X", file: "sum.md" });
    expect(parse(["pin", "hello world"])).toEqual({ command: "pin", session: null, target: "hello world" });
    expect(parse(["pin", "--session", "X", "note.md"])).toEqual({ command: "pin", session: "X", target: "note.md" });
    expect(parse(["open-port", "pc-3:5900"])).toEqual({ command: "open-port", node: "pc-3", port: 5900 });
    expect(parse(["sessions"])).toEqual({ command: "sessions" });
    for (const h of [["--help"], ["-h"], ["help"]]) expect(parse(h)).toEqual({ command: "help" });
  });

  it("returns an error for bad input", async () => {
    const parse = await loadParseArgs();
    const bad: string[][] = [
      [],
      ["frobnicate"],
      ["save-summary"],
      ["save-summary", "sum.md"],
      ["save-summary", "--session", "X"],
      ["save-summary", "--session", "", "sum.md"],
      ["save-summary", "--session", "X", "a.md", "b.md"],
      ["save-summary", "--bogus", "--session", "X", "sum.md"],
      ["pin"],
      ["open-port"],
      ["open-port", "pc-3"],
      ["open-port", "pc-3:0"],
      ["open-port", "pc-3:65536"],
      ["open-port", "pc-3:abc"],
      ["open-port", "pc 3:5900"],
      ["sessions", "extra"],
    ];
    for (const argv of bad) {
      const r = parse(argv);
      expect(r, JSON.stringify(argv)).toHaveProperty("error");
      expect(typeof r.error).toBe("string");
      expect((r.error as string).length).toBeGreaterThan(0);
    }
  });
});

describe("T6 shatter command: help and exit codes", () => {
  it("--help, -h and help print the usage to stdout and exit 0", async () => {
    for (const a of ["--help", "-h", "help"]) {
      const r = await run([a]);
      expect(r.code, a).toBe(0);
      for (const word of ["save-summary", "pin", "open-port", "sessions", "--session"]) expect(r.stdout, `${a}: ${word}`).toContain(word);
      expect(r.stderr).toBe("");
    }
  });

  it("no arguments or an unknown command: usage on stderr, exit 2, nothing on stdout", async () => {
    for (const args of [[], ["frobnicate"]]) {
      const r = await run(args);
      expect(r.code, args.join(" ")).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("save-summary");
    }
  });

  it("usage errors exit 2 and write nothing", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "inbox");
    const file = path.join(tmp("shatter-t6-src-"), "sum.md");
    writeFileSync(file, SUMMARY);
    const txt = path.join(path.dirname(file), "sum.txt");
    writeFileSync(txt, SUMMARY);
    const cases = [["save-summary", file], ["save-summary", "--session", "X"], ["save-summary", "--session", "X", txt], ["open-port", "pc-3"], ["open-port", "pc-3:70000"]];
    for (const args of cases) {
      const r = await run(args, { SHATTER_INBOX: inbox, SHATTER_LOCAL_PORT: "1" });
      expect(r.code, args.join(" ")).toBe(2);
      expect(r.stderr.trim().length).toBeGreaterThan(0);
    }
    expect(listing(inbox)).toEqual([]);
  });

  it("a missing or empty summary file exits 1 and writes nothing", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "inbox");
    const dir = tmp("shatter-t6-src-");
    writeFileSync(path.join(dir, "empty.md"), "");
    for (const f of [path.join(dir, "missing.md"), path.join(dir, "empty.md")]) {
      const r = await run(["save-summary", "--session", "X", f], { SHATTER_INBOX: inbox });
      expect(r.code, f).toBe(1);
      expect(r.stderr.trim().length).toBeGreaterThan(0);
    }
    expect(listing(inbox).filter((n) => !n.startsWith("."))).toEqual([]);
  });

  it("sessions and open-port exit 3 when the app is not running", async () => {
    // Port 1 on loopback: nothing listens (connection refused).
    for (const args of [["sessions"], ["open-port", "pc-3:5900"]]) {
      const r = await run(args, { SHATTER_LOCAL_PORT: "1" });
      expect(r.code, args.join(" ")).toBe(3);
      expect(r.stderr).toMatch(/not running|not reachable|cannot reach/i);
    }
  });
});

describe("T6 shatter command: writes the expected inbox file", () => {
  it("save-summary writes <session>__<name>.md with the file's bytes, creating the inbox", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "Shatter", "inbox");
    const src = tmp("shatter-t6-src-");
    writeFileSync(path.join(src, "sum.md"), SUMMARY);
    const r = await run(["save-summary", "--session", "Bracket review", "sum.md"], { SHATTER_INBOX: inbox }, src);
    expect(r.code, r.stderr).toBe(0);
    expect(listing(inbox)).toEqual(["Bracket review__sum.md"]);
    expect(readFileSync(path.join(inbox, "Bracket review__sum.md"), "utf8")).toBe(SUMMARY);
    expect(r.stdout).toContain("Bracket review__sum.md");
  });

  it("save-summary keeps a front-matter file as it is and refuses a session name that is a path", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "inbox");
    const src = tmp("shatter-t6-src-");
    const fm = readFileSync(path.join(fixtures, "summary-frontmatter.md"), "utf8");
    writeFileSync(path.join(src, "fm.md"), fm);
    expect((await run(["save-summary", "--session", "Pump", path.join(src, "fm.md")], { SHATTER_INBOX: inbox })).code).toBe(0);
    expect(readFileSync(path.join(inbox, "Pump__fm.md"), "utf8")).toBe(fm);
    for (const bad of ["../x", "a/b", "a\\b", "a__b"]) {
      const r = await run(["save-summary", "--session", bad, path.join(src, "fm.md")], { SHATTER_INBOX: inbox });
      expect(r.code, bad).toBe(2);
    }
    expect(listing(inbox)).toEqual(["Pump__fm.md"]);
  });

  it("the default inbox is <USERPROFILE>/Shatter/inbox", async () => {
    const home = tmp("shatter-t6-home-");
    const src = tmp("shatter-t6-src-");
    writeFileSync(path.join(src, "sum.md"), SUMMARY);
    const env = { USERPROFILE: home, HOME: home, SHATTER_INBOX: "" };
    const r = await run(["save-summary", "--session", "X", path.join(src, "sum.md")], env);
    expect(r.code, r.stderr).toBe(0);
    expect(listing(path.join(home, "Shatter", "inbox"))).toEqual(["X__sum.md"]);
  });

  it("pin text writes a markdown clip with `type: clip` front-matter", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "inbox");
    const r = await run(["pin", "--session", "Bracket review", "Use a 3 mm fillet."], { SHATTER_INBOX: inbox });
    expect(r.code, r.stderr).toBe(0);
    const files = listing(inbox);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^Bracket review__pin-.+\.md$/);
    const fm = parseFrontMatter(readFileSync(path.join(inbox, files[0]), "utf8"));
    expect(fm.data).toMatchObject({ type: "clip", session: "Bracket review" });
    expect(fm.body.trim()).toBe("Use a 3 mm fillet.");
  });

  it("pin of a .md file keeps its name and text; of a .png copies the bytes", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "inbox");
    const src = tmp("shatter-t6-src-");
    writeFileSync(path.join(src, "note.md"), "# Note\n\nHole spacing 25 mm.\n");
    const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
    writeFileSync(path.join(src, "shot.png"), png);
    expect((await run(["pin", path.join(src, "note.md")], { SHATTER_INBOX: inbox })).code).toBe(0);
    expect((await run(["pin", path.join(src, "shot.png")], { SHATTER_INBOX: inbox })).code).toBe(0);
    expect(listing(inbox)).toEqual(["note.md", "shot.png"]);
    const fm = parseFrontMatter(readFileSync(path.join(inbox, "note.md"), "utf8"));
    expect(fm.data.type).toBe("clip");
    expect(fm.body.trim()).toBe("# Note\n\nHole spacing 25 mm.");
    expect(readFileSync(path.join(inbox, "shot.png")).equals(png)).toBe(true);
  });

  it("leaves no .tmp or partial file behind", async () => {
    const inbox = path.join(tmp("shatter-t6-cli-"), "inbox");
    const src = tmp("shatter-t6-src-");
    writeFileSync(path.join(src, "sum.md"), SUMMARY);
    await run(["save-summary", "--session", "X", path.join(src, "sum.md")], { SHATTER_INBOX: inbox });
    await run(["pin", "text"], { SHATTER_INBOX: inbox });
    expect(listing(inbox).filter((n) => /\.(tmp|part)$|~$/.test(n))).toEqual([]);
  });
});

describe("T6 shatter command: talks to the running app on the local port", () => {
  async function startLocal(sessions = [{ id: "s-1", name: "Bracket review", slug: "bracket-review", state: "wip" as const }, { id: "s-2", name: "Pump housing", slug: "pump-housing", state: "usable" as const }], openPort?: (t: { node: string; port: number }) => void) {
    const srv = createLocalServer({ http, sessions: () => sessions, ...(openPort ? { openPort } : {}) });
    const port = await srv.listen(0);
    cleanups.push(() => srv.close());
    return { env: { SHATTER_LOCAL_PORT: String(port) } };
  }

  it("sessions lists the sessions of the running app, one per line, with the state", async () => {
    const { env } = await startLocal();
    const r = await run(["sessions"], env);
    expect(r.code, r.stderr).toBe(0);
    const lines = r.stdout.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/Bracket review\s+wip/);
    expect(lines[1]).toMatch(/Pump housing\s+usable/);
  });

  it("sessions with none prints No sessions", async () => {
    const { env } = await startLocal([]);
    const r = await run(["sessions"], env);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe("No sessions");
  });

  it("open-port sends the node and port and exits 0", async () => {
    const opened: { node: string; port: number }[] = [];
    const { env } = await startLocal(undefined, (t) => void opened.push(t));
    const r = await run(["open-port", "pc-3:5900"], env);
    expect(r.code, r.stderr).toBe(0);
    expect(opened).toEqual([{ node: "pc-3", port: 5900 }]);
    expect(r.stdout.trim().length).toBeGreaterThan(0);
  });

  it("open-port exits 1 with the app's message while Open port is not wired (501)", async () => {
    const { env } = await startLocal();
    const r = await run(["open-port", "pc-3:5900"], env);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/not available yet/i);
  });
});

describe("T6 shatter command: integration, save-summary reaches the host", () => {
  it("`save-summary --session X sum.md` puts the summary in X's summaries/ on the host within 5 s, with no network call", async () => {
    // Host: real server and storage in a temp save location.
    const save = tmp("shatter-t6-host-");
    const storage = createStorage({ fs, path, root: save });
    const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
    const port = await server.listen(0, "127.0.0.1");
    cleanups.push(() => server.close());
    const client = createClient({ baseUrl: `http://127.0.0.1:${port}`, password: PASSWORD });
    const s = await client.create({ name: "Bracket review" });

    // This PC: the inbox router (real fs, real timers) delivers to the host, as the app's main process wires it.
    const inbox = path.join(tmp("shatter-t6-pc-"), "Shatter", "inbox");
    const router = createInboxRouter({
      fs: fs as never,
      path,
      inbox,
      debounceMs: 100,
      rescanMs: 500,
      sessions: async () => (await client.list()).map((x) => ({ id: x.id, name: x.name, slug: x.slug })),
      deliver: async (item) => {
        if (item.kind === "summary") await client.addSummary(item.sessionId, { body: item.body, source: item.source });
      },
    });
    router.start();
    cleanups.push(() => router.stop());

    // The command runs with a preload that records every network use (sockets and DNS); there must be none.
    const logDir = tmp("shatter-t6-net-");
    const log = path.join(logDir, "net.log");
    const preload = path.join(logDir, "record-net.mjs");
    writeFileSync(
      preload,
      `import net from "node:net"; import dns from "node:dns"; import { appendFileSync } from "node:fs";
const log = process.env.NET_LOG;
const note = (what) => appendFileSync(log, what + "\\n");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) { note("connect " + JSON.stringify(a[0])); return connect.apply(this, a); };
const lookup = dns.lookup;
dns.lookup = function (...a) { note("lookup " + a[0]); return lookup.apply(this, a); };
`,
    );
    const src = tmp("shatter-t6-src-");
    writeFileSync(path.join(src, "sum.md"), SUMMARY);
    const started = Date.now();
    const r = await run(["save-summary", "--session", "Bracket review", "sum.md"], { SHATTER_INBOX: inbox, NET_LOG: log, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` }, src);
    expect(r.code, r.stderr).toBe(0);
    expect(fs.existsSync(log) ? readFileSync(log, "utf8") : "").toBe("");

    let listed = await client.listSummaries(s.id);
    while (listed.length === 0 && Date.now() - started < 5000) {
      await new Promise((res) => setTimeout(res, 100));
      listed = await client.listSummaries(s.id);
    }
    expect(Date.now() - started).toBeLessThan(5000);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ sessionId: s.id, source: "hook" });
    expect(readFileSync(path.join(save, s.slug, listed[0].savedTo), "utf8")).toBe(SUMMARY);
    expect(await client.summaryBody(s.id, listed[0].id)).toBe(SUMMARY);
    // The inbox file moved to done/.
    expect(listing(inbox).filter((n) => n.endsWith(".md"))).toEqual([]);
    expect(listing(path.join(inbox, "done"))).toContain("Bracket review__sum.md");
  });
});
