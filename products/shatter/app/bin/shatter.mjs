#!/usr/bin/env node
// T6: the `shatter` command (SPEC "Architecture"). Plain ESM, Node built-ins only.
//   save-summary --session <name> <file.md>   write the summary into this PC's inbox (no network; works while the app is closed)
//   pin [--session <name>] <file or text>      write a clip into the inbox
//   open-port <node>:<port>                    ask the running app (127.0.0.1:3601) to open a port
//   sessions                                   list the running app's sessions
// Environment (A): SHATTER_INBOX (default <home>/Shatter/inbox, home = USERPROFILE, else HOME);
//   SHATTER_LOCAL_PORT (default 3601, always on 127.0.0.1).
// Exit codes (A): 0 done; 1 failed; 2 usage error; 3 the app is not reachable.
import * as fs from "node:fs";
import * as os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXIT = { ok: 0, failed: 1, usage: 2, unreachable: 3 };
export const DEFAULT_LOCAL_PORT = 3601;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const NODE = /^[A-Za-z0-9.-]{1,253}$/;

export const USAGE = `Shatter command

Usage:
  shatter save-summary --session <name> <file.md>   Save a Claude Code summary to a session (through the inbox)
  shatter pin [--session <name>] <file or text>     Pin a Markdown file, an image or a line of text
  shatter open-port <node>:<port>                   Ask the running Shatter app to open a port
  shatter sessions                                  List the sessions of the running Shatter app
  shatter --help                                    Show this help

Options:
  --session <name>   The session (its name, folder name or id); also --session=<name>

Environment:
  SHATTER_INBOX        The inbox folder (default: <home>/Shatter/inbox)
  SHATTER_LOCAL_PORT   The app's local port on 127.0.0.1 (default: 3601)

Exit codes: 0 done, 1 failed, 2 usage error, 3 the Shatter app is not reachable.
`;

/** Why a session name is refused (it becomes part of a file name), or null. */
function badSession(name) {
  if (!name.trim()) return "The --session name is empty.";
  if (/[/\\]/.test(name) || name.includes("__") || name.includes("..") || /[\0<>:"|?*]/.test(name)) return `The session name ${JSON.stringify(name)} may not hold "/", "\\", "__", "..", or <>:"|?*.`;
  return null;
}

/** Parse the command line (without "node" and the script). */
export function parseArgs(argv) {
  if (!argv.length) return { error: "No command given." };
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") return { command: "help" };
  if (!["save-summary", "pin", "open-port", "sessions"].includes(command)) return { error: `Unknown command ${JSON.stringify(command)}.` };
  let session = null;
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--help" || a === "-h") return { command: "help" };
    if (a === "--session" || a.startsWith("--session=")) {
      if (command === "open-port" || command === "sessions") return { error: `${command} takes no --session.` };
      const v = a === "--session" ? rest[++i] : a.slice("--session=".length);
      if (v === undefined) return { error: "--session needs a name." };
      session = v;
      continue;
    }
    if (a.startsWith("-") && a !== "-") return { error: `Unknown option ${JSON.stringify(a)}.` };
    positional.push(a);
  }
  if (session !== null) {
    const why = badSession(session);
    if (why) return { error: why };
  }
  if (command === "sessions") return positional.length ? { error: "sessions takes no arguments." } : { command };
  if (command === "open-port") {
    if (positional.length !== 1) return { error: "open-port needs one target, <node>:<port>." };
    const m = /^(.+):(\d{1,5})$/.exec(positional[0]);
    const port = m ? Number(m[2]) : NaN;
    if (!m || !NODE.test(m[1]) || !Number.isInteger(port) || port < 1 || port > 65535) return { error: `${JSON.stringify(positional[0])} is not <node>:<port> (port 1-65535).` };
    return { command, node: m[1], port };
  }
  if (command === "pin") {
    if (positional.length !== 1) return { error: "pin needs one file or one text (put text with spaces in quotes)." };
    return { command, session, target: positional[0] };
  }
  // save-summary
  if (session === null) return { error: "save-summary needs --session <name>." };
  if (positional.length !== 1) return { error: "save-summary needs one .md file." };
  if (!/\.md$/i.test(positional[0])) return { error: `${JSON.stringify(positional[0])} is not a .md file.` };
  return { command, session, file: positional[0] };
}

function inboxDir(env) {
  if (env.SHATTER_INBOX) return path.resolve(env.SHATTER_INBOX);
  const home = env.USERPROFILE || env.HOME || os.homedir();
  return path.join(home, "Shatter", "inbox");
}

function localPort(env) {
  if (!env.SHATTER_LOCAL_PORT) return DEFAULT_LOCAL_PORT;
  const n = Number(env.SHATTER_LOCAL_PORT);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

class Failure extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Write `data` into the inbox as `name`, never over another file: the bytes go to a hidden temp file, which is then
 *  hard-linked to the first free name (an exclusive create: EEXIST → -2, -3 ...), so two hooks at once never clash
 *  and the watcher never reads a part. A file system without hard links gets an exclusive "wx" write instead. */
function writeInbox(inbox, name, data) {
  fs.mkdirSync(inbox, { recursive: true });
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  const candidate = (n) => path.join(inbox, n === 1 ? name : `${stem}-${n}${ext}`);
  const tmp = path.join(inbox, `.${name}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, data, { flag: "wx" });
  try {
    for (let n = 1; n < 10_000; n++) {
      const target = candidate(n);
      try {
        fs.linkSync(tmp, target);
        return target;
      } catch (e) {
        if (e.code === "EEXIST") continue;
        if (!["EPERM", "ENOTSUP", "EXDEV", "ENOSYS", "EINVAL"].includes(e.code)) throw e;
        // No hard links here: an exclusive create of the target itself.
        try {
          fs.writeFileSync(target, data, { flag: "wx" });
          return target;
        } catch (e2) {
          if (e2.code === "EEXIST") continue;
          throw e2;
        }
      }
    }
    throw new Error(`The inbox ${inbox} has no free name for ${name}.`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function readSource(file) {
  try {
    return fs.readFileSync(file);
  } catch (e) {
    throw new Failure(EXIT.failed, `Cannot read ${file} (${e.code ?? e.message}).`);
  }
}

const frontMatter = (session) => `---\ntype: clip\n${session ? `session: ${JSON.stringify(session)}\n` : ""}---\n`;
const prefix = (session) => (session ? `${session}__` : "");

function saveSummary(args, env, cwd) {
  const file = path.resolve(cwd, args.file);
  const data = readSource(file);
  if (!data.toString("utf8").trim()) throw new Failure(EXIT.failed, `${file} is empty.`);
  return `Saved to ${writeInbox(inboxDir(env), `${args.session}__${path.basename(file)}`, data)}`;
}

function pin(args, env, cwd) {
  const inbox = inboxDir(env);
  const file = path.resolve(cwd, args.target);
  let isFile;
  try {
    isFile = fs.statSync(file).isFile();
  } catch {
    isFile = false;
  }
  if (isFile && /\.md$/i.test(file)) {
    const text = readSource(file).toString("utf8");
    return `Pinned ${writeInbox(inbox, prefix(args.session) + path.basename(file), frontMatter(args.session) + text)}`;
  }
  if (isFile && IMAGE.test(file)) return `Pinned ${writeInbox(inbox, prefix(args.session) + path.basename(file), readSource(file))}`;
  if (!args.target.trim()) throw new Failure(EXIT.usage, "Nothing to pin.");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `Pinned ${writeInbox(inbox, `${prefix(args.session)}pin-${stamp}.md`, `${frontMatter(args.session)}${args.target}\n`)}`;
}

/** One request to the app on 127.0.0.1. */
async function callApp(env, method, route, body) {
  const port = localPort(env);
  if (port === null) throw new Failure(EXIT.usage, `SHATTER_LOCAL_PORT ${JSON.stringify(env.SHATTER_LOCAL_PORT)} is not a port (1-65535).`);
  const http = await import("node:http");
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      { host: "127.0.0.1", port, path: route, method, timeout: 5000, headers: payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {} },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          let json;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    const unreachable = () => reject(new Failure(EXIT.unreachable, `Shatter is not running, or cannot reach it on 127.0.0.1:${port}. Start the Shatter app and try again.`));
    req.on("timeout", () => {
      req.destroy();
      unreachable();
    });
    req.on("error", unreachable);
    req.end(payload);
  });
}

const appError = (r) => (r.json && typeof r.json.error === "string" ? r.json.error : `The Shatter app answered ${r.status}.`);

async function sessions(env) {
  const r = await callApp(env, "GET", "/sessions");
  if (r.status !== 200 || !Array.isArray(r.json)) throw new Failure(EXIT.failed, appError(r));
  if (!r.json.length) return "No sessions";
  return r.json.map((s) => `${s.name}\t${s.state}`).join("\n");
}

async function openPort(args, env) {
  const r = await callApp(env, "POST", "/open-port", { node: args.node, port: args.port });
  if (r.status !== 202) throw new Failure(EXIT.failed, appError(r));
  return `Shatter is opening ${args.node}:${args.port}.`;
}

/** Run the command; returns the exit code. */
export async function main(argv, { env = process.env, cwd = process.cwd(), out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s) } = {}) {
  const args = parseArgs(argv);
  if ("error" in args) {
    if (!argv.length || !["save-summary", "pin", "open-port", "sessions"].includes(argv[0])) err(`shatter: ${args.error}\n\n${USAGE}`);
    else err(`shatter: ${args.error} Run "shatter --help" for the usage.\n`);
    return EXIT.usage;
  }
  try {
    let text;
    if (args.command === "help") text = USAGE.trimEnd();
    else if (args.command === "save-summary") text = saveSummary(args, env, cwd);
    else if (args.command === "pin") text = pin(args, env, cwd);
    else if (args.command === "sessions") text = await sessions(env);
    else text = await openPort(args, env);
    out(`${text}\n`);
    return EXIT.ok;
  } catch (e) {
    const code = e instanceof Failure ? e.code : EXIT.failed;
    err(`shatter: ${e instanceof Error ? e.message : String(e)}\n`);
    return code;
  }
}

const isEntry = (() => {
  try {
    return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isEntry) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
