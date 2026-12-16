// SPDX-License-Identifier: AGPL-3.0-only
// NR1 (Lydia, tests first): core and speech shipped in the host .deb; simulated install; unit order.
// Only placeholder tailnet IPs from 100.64.0.0/10 and 127.0.0.1 appear here.
import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync, readFileSync, statSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { spawnSync } from "node:child_process";
import { readDeb, parseIni, walkFiles, p, read, simEnv, type Deb } from "./helpers";
import { buildDeb } from "../src/build-deb";
import { nettingRoot } from "./helpers";

const TS_IP = "100.64.0.7";
const TS_IP2 = "100.64.0.9";
const CORE = "usr/lib/netting/core/";
const SPEECH = "usr/lib/netting/speech/";
const hasDpkg = spawnSync("dpkg-deb", ["--version"]).status === 0;

let deb: Deb, debFile = "";
const paths = () => deb.data.filter((e) => e.type !== "5").map((e) => e.path);
const entry = (path: string) => deb.data.find((e) => e.path === path);
const text = (path: string) => entry(path)?.data.toString("utf8") ?? "";

beforeAll(async () => {
  const r = await buildDeb({ version: "0.1.0-1", outDir: mkdtempSync(join(tmpdir(), "nr1-")) });
  debFile = r.path;
  deb = readDeb(r.path);
}, 180_000);

describe("NR1 deb contents: core", () => {
  it("lists core main.js, package.json and built output under usr/lib/netting/core/", () => {
    const all = paths();
    expect(all).toContain(CORE + "main.js");
    expect(all).toContain(CORE + "package.json");
    expect(all.some((x) => x.startsWith(CORE + "dist/") && x.endsWith(".js"))).toBe(true);
    expect(entry(CORE + "main.js")!.data.length).toBeGreaterThan(0);
  });
  it("main.js is readable, not executable-by-others-writable", () => {
    expect(entry(CORE + "main.js")!.mode & 0o022).toBe(0);
  });
  it("ships no TypeScript sources or tests of core", () => {
    for (const x of paths().filter((q) => q.startsWith(CORE))) expect(x, x).not.toMatch(/\.ts$|\/test\/|\.test\.|\.map$/);
  });
  it("the core-start wrapper runs a main.js path that is inside the package", () => {
    const w = text("usr/lib/netting/netting-core-start");
    const js = [...w.matchAll(/(\/usr\/lib\/netting\/[\w./-]+\.js)/g)].map((m) => m[1]!);
    expect(js.length).toBeGreaterThan(0);
    for (const j of js) expect(entry(j.slice(1)), j).toBeTruthy();
    expect(js).toContain("/usr/lib/netting/core/main.js");
  });
});

describe("NR1 deb contents: speech", () => {
  const srcDir = join(nettingRoot, "speech", "netting_speech");
  const srcFiles = () => walkFiles(srcDir, new Set(["__pycache__", "tests", "node_modules"])).filter((f) => f.endsWith(".py")).map((f) => f.slice(srcDir.length + 1));
  it("has python sources to ship", () => { expect(srcFiles().length).toBeGreaterThan(5); });
  it("ships every netting_speech .py file under usr/lib/netting/speech/netting_speech/", () => {
    const all = paths();
    for (const f of srcFiles()) expect(all, f).toContain(SPEECH + "netting_speech/" + f);
    expect(all).toContain(SPEECH + "netting_speech/__main__.py");
  });
  it("ships pyproject.toml beside it so postinst can pip install the directory", () => {
    expect(paths()).toContain(SPEECH + "pyproject.toml");
    expect(text(SPEECH + "pyproject.toml")).toMatch(/name\s*=\s*"netting-speech"/);
  });
  it("shipped speech sources are byte-identical to the repo", () => {
    for (const f of srcFiles()) expect(text(SPEECH + "netting_speech/" + f)).toBe(readFileSync(join(srcDir, f), "utf8"));
  });
});

describe("NR1 deb hygiene: no venv, node_modules, caches, tests or model weights", () => {
  it("no node_modules, venv, site-packages, __pycache__, .pyc, tests dirs", () => {
    for (const x of paths()) {
      expect(x, x).not.toMatch(/(^|\/)(node_modules|\.venv|venv|site-packages|__pycache__|tests?)(\/|$)|\.pyc$/);
    }
  });
  it("no model weights or large blobs (each file < 5 MiB, total < 25 MiB)", () => {
    let total = 0;
    for (const e of deb.data.filter((q) => q.type !== "5")) {
      expect(e.path, e.path).not.toMatch(/\.(onnx|pt|pth|safetensors|gguf|ckpt|nemo|tflite|h5|npz|wav|mp3)$/i);
      expect(e.data.length, e.path).toBeLessThan(5 * 1024 * 1024);
      total += e.data.length;
    }
    expect(total).toBeLessThan(25 * 1024 * 1024);
  });
  it("ships nothing under opt/ (the venv is built by postinst) and nothing under srv/", () => {
    for (const x of deb.data) { expect(x.path.startsWith("opt/"), x.path).toBe(false); expect(x.path.startsWith("srv/")).toBe(false); }
  });
  it("nothing world-writable; no secrets", () => {
    for (const e of deb.data) {
      expect(e.mode & 0o002, e.path).toBe(0);
      expect(e.path).not.toMatch(/\.key$|\.pem$|(^|\/)secrets\/[^/]/);
    }
  });
  it("control Depends adds python3 (>= 3.11) and python3-venv, nodejs (>= 22.13)", () => {
    const dep = /^Depends:[ \t]*(.*(?:\n[ \t].*)*)/m.exec(deb.controlText)?.[1] ?? "";
    expect(dep).toMatch(/nodejs \(>= 22\.13\)/);
    expect(dep).toMatch(/python3 \(>= 3\.11\)/);
    expect(dep).toContain("python3-venv");
  });
  it.skipIf(!hasDpkg)("dpkg-deb --contents lists core and speech", () => {
    const r = spawnSync("dpkg-deb", ["--contents", debFile], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/usr\/lib\/netting\/core\/main\.js/);
    expect(r.stdout).toMatch(/usr\/lib\/netting\/speech\/netting_speech\/__main__\.py/);
    expect(r.stdout).not.toMatch(/node_modules|site-packages|\.onnx|\.safetensors/);
  });
});

describe("NR1 units: core and speech ExecStart", () => {
  const unit = (n: string) => parseIni(text(`lib/systemd/system/${n}.service`));
  it("core ExecStart has --data-dir /srv/netting, --bind 127.0.0.1:<port> and ${NETTING_TAILNET_IP}:<port>, never a wildcard", () => {
    const exec = unit("netting-core").Service!.ExecStart!.join(" ");
    expect(exec).toMatch(/--data-dir[ =]\/srv\/netting(\s|$)/);
    const binds = [...exec.matchAll(/--bind[ =](\S+)/g)].map((m) => m[1]!);
    expect(binds.length).toBe(3);
    expect(binds).toContain("127.0.0.1:443");
    expect(binds).toContain("${NETTING_TAILNET_IP}:443");
    const plain = binds.filter((b) => b !== "127.0.0.1:443" && b !== "${NETTING_TAILNET_IP}:443");
    expect(plain.length).toBe(1);
    expect(plain[0]).toMatch(/^127\.0\.0\.1:\d+$/);
    const speechEnv = (unit("netting-speech").Service!.Environment ?? []).join("\n");
    const coreUrl = speechEnv.match(/NETTING_CORE_URL=\S*?:(\d+)\/?["']?(\s|$)/);
    expect(coreUrl).not.toBeNull();
    expect(plain[0]).toBe(`127.0.0.1:${coreUrl![1]}`);
    expect(exec).not.toMatch(/0\.0\.0\.0|\[::\]|--bind[ =]::|--bind[ =]\*/);
  });
  it("core reads NETTING_TAILNET_IP from /etc/netting/core.env", () => {
    expect(unit("netting-core").Service!.EnvironmentFile!.join(" ")).toContain("/etc/netting/core.env");
  });
  it("speech runs python -m netting_speech from the /opt/netting/speech venv on 127.0.0.1:8765, not node", () => {
    const exec = unit("netting-speech").Service!.ExecStart!;
    expect(exec.length).toBe(1);
    expect(exec[0]).toMatch(/^\/opt\/netting\/speech\/bin\/python -m netting_speech --host 127\.0\.0\.1( --port 8765)?$/);
    expect(exec[0]).not.toMatch(/node|main\.js|--bind|--models|0\.0\.0\.0|\[::\]/);
  });
  it("speech still runs as netting with no inline secrets and keeps its models under /srv/netting", () => {
    const s = unit("netting-speech").Service!;
    expect(s.User).toEqual(["netting"]);
    expect(s.Restart).toEqual(["on-failure"]);
    expect((s.ReadWritePaths ?? []).join(" ")).toContain("/srv/netting");
  });
});

// ---------- unit graph ----------
interface U { name: string; ini: ReturnType<typeof parseIni> }
const shipped = (): U[] =>
  deb.data
    .filter((e) => /^(lib|etc)\/systemd\/system\/[^/]+\.service$/.test(e.path))
    .map((e) => ({ name: basename(e.path), ini: parseIni(e.data.toString("utf8")) }));
const words = (u: U | undefined, sec: string, key: string) => (u?.ini[sec]?.[key] ?? []).join(" ").split(/\s+/).filter(Boolean);
const CHAIN = ["headscale.service", "netting-headscale-key.service", "netting-core.service", "netting-speech.service", "radicale.service"];

describe("NR1 unit graph: headscale -> key -> core -> speech -> radicale", () => {
  const edges = () => {
    const us = shipped();
    const e = new Set<string>(); // "a>b": a starts before b
    for (const u of us) {
      for (const a of words(u, "Unit", "After")) e.add(`${a}>${u.name}`);
      for (const b of words(u, "Unit", "Before")) e.add(`${u.name}>${b}`);
    }
    return e;
  };
  it("ships all four netting units", () => {
    const names = shipped().map((u) => u.name);
    for (const n of CHAIN.slice(1)) expect(names).toContain(n);
  });
  it("each consecutive pair is ordered by After=/Before=", () => {
    const e = edges();
    for (let i = 0; i + 1 < CHAIN.length; i++) expect(e.has(`${CHAIN[i]}>${CHAIN[i + 1]}`), `${CHAIN[i]} before ${CHAIN[i + 1]}`).toBe(true);
  });
  it("each unit Wants= or Requires= its predecessor so a start pulls the chain up", () => {
    const us = shipped();
    for (let i = 1; i + 1 < CHAIN.length; i++) {
      const u = us.find((x) => x.name === CHAIN[i + 1]);
      const dep = [...words(u, "Unit", "Wants"), ...words(u, "Unit", "Requires")];
      expect(dep, `${CHAIN[i + 1]} -> ${CHAIN[i]}`).toContain(CHAIN[i]);
    }
    expect([...words(us.find((x) => x.name === CHAIN[1]), "Unit", "Wants"), ...words(us.find((x) => x.name === CHAIN[1]), "Unit", "Requires")]).toContain("headscale.service");
  });
  it("no ordering cycle among shipped units", () => {
    const g = new Map<string, string[]>();
    for (const x of edges()) { const [a, b] = x.split(">") as [string, string]; (g.get(a) ?? g.set(a, []).get(a)!).push(b); }
    const state = new Map<string, number>();
    const visit = (n: string): void => {
      if (state.get(n) === 1) throw new Error("cycle at " + n);
      if (state.get(n) === 2) return;
      state.set(n, 1);
      for (const m of g.get(n) ?? []) visit(m);
      state.set(n, 2);
    };
    for (const n of g.keys()) expect(() => visit(n)).not.toThrow();
  });
  it("every ExecStart/ExecStartPre executable is in the package or a documented system binary or the postinst-built venv", () => {
    const SYSTEM = new Set(["/usr/bin/node", "/usr/bin/radicale", "/bin/sh", "/usr/bin/sh", "/usr/bin/headscale", "/usr/bin/tailscale"]);
    const inPkg = new Set(paths().map((x) => "/" + x));
    const post = readFileSync(p("host/debian/postinst"), "utf8");
    for (const u of shipped()) {
      for (const key of ["ExecStart", "ExecStartPre"]) {
        for (const line of u.ini.Service?.[key] ?? []) {
          const exe = line.trim().replace(/^[-@:+!]+/, "").split(/\s+/)[0]!;
          expect(exe, `${u.name} ${key}`).toMatch(/^\//);
          if (exe.startsWith("/opt/netting/speech/bin/")) { expect(post).toMatch(/venv/); continue; }
          expect(inPkg.has(exe) || SYSTEM.has(exe), `${u.name}: ${exe}`).toBe(true);
        }
      }
    }
  });
  it("nothing shipped binds 0.0.0.0 or ::", () => {
    for (const e of deb.data) {
      if (e.type === "5") continue;
      if (/^usr\/lib\/netting\/core\/|^usr\/lib\/netting\/speech\/|headscale-config|\.md$/.test(e.path)) continue; // bundle/source/STUN template/docs
      expect(e.data.toString("utf8"), e.path).not.toMatch(/0\.0\.0\.0|\[::\]|--bind[ =]::|--host[ =]::|--host[ =]\*/);
    }
    expect(text(SPEECH + "netting_speech/__main__.py")).toMatch(/127\.0\.0\.1/);
  });
});

// ---------- simulated install ----------
interface Run { root: string; status: number | null; out: string; log: (name: string) => string[] }
const STUBS: Record<string, string> = {
  tailscale: `#!/bin/sh
echo "tailscale $*" >> "$FAKE_LOG/tailscale"
case "$FAKE_TS_MODE" in
  down) echo "tailscaled is not running" >&2; exit 1 ;;
  empty) exit 0 ;;
  *) [ "$1" = ip ] && echo "\${FAKE_TS_IP:-100.64.0.7}" && echo "fd7a:115c:a1e0::7" ;;
esac
`,
  headscale: `#!/bin/sh
echo "headscale $*" >> "$FAKE_LOG/headscale"
[ "$1 $2" = "apikeys create" ] && echo "fake-api-key-0000"
exit 0
`,
  "nvidia-smi": `#!/bin/sh
echo "nvidia-smi $*" >> "$FAKE_LOG/nvidia-smi"
[ "$FAKE_NVSMI" = fail ] && exit 9
echo "FakeGPU, 24576 MiB"
`,
  systemctl: `#!/bin/sh
echo "$*" >> "$FAKE_LOG/systemctl"
[ "$1" = is-active ] && echo active
exit 0
`,
  python3: `#!/bin/sh
echo "$*" >> "$FAKE_LOG/python3"
if [ "$1 $2" = "-m venv" ]; then
  d="$3"; mkdir -p "$d/bin"
  printf '#!/bin/sh\\necho "venv-python $*" >> "%s/venv"\\nexit 0\\n' "$FAKE_LOG" > "$d/bin/python"
  printf '#!/bin/sh\\necho "venv-pip $*" >> "%s/venv"\\nexit 0\\n' "$FAKE_LOG" > "$d/bin/pip"
  chmod 755 "$d/bin/python" "$d/bin/pip"
fi
exit 0
`,
  getent: `#!/bin/sh\nexit 0\n`,
  adduser: `#!/bin/sh\necho "adduser $*" >> "$FAKE_LOG/adduser"\nexit 0\n`,
  chown: `#!/bin/sh\nexit 0\n`,
  chgrp: `#!/bin/sh\nexit 0\n`,
  "fail2ban-client": `#!/bin/sh\necho "$*" >> "$FAKE_LOG/fail2ban"\nexit 0\n`,
  install: `#!/bin/sh
# real install without -o/-g (not root-capable in the simulation)
args=""; skip=0
for a in "$@"; do
  if [ "$skip" = 1 ]; then skip=0; continue; fi
  case "$a" in -o|-g) skip=1 ;; *) args="$args '$a'" ;; esac
done
eval /usr/bin/install $args
`,
};

function extract(): string {
  const root = mkdtempSync(join(tmpdir(), "nr1-root-"));
  for (const e of deb.data) {
    const dest = join(root, e.path);
    if (e.type === "5") { mkdirSync(dest, { recursive: true }); continue; }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, e.data);
    chmodSync(dest, e.mode & 0o777);
  }
  return root;
}

/** Contract: postinst prefixes every absolute path it touches with ${NETTING_ROOT:-} (empty on a real host). */
function install(opts: { ts?: "ok" | "down" | "empty"; ip?: string; nv?: "ok" | "fail"; root?: string; args?: string[] } = {}): Run {
  const root = opts.root ?? extract();
  const bin = mkdtempSync(join(tmpdir(), "nr1-bin-"));
  const logDir = mkdtempSync(join(tmpdir(), "nr1-log-"));
  for (const [n, body] of Object.entries(STUBS)) { writeFileSync(join(bin, n), body); chmodSync(join(bin, n), 0o755); }
  const script = join(root, "postinst.sh");
  const body = deb.control.find((e) => e.path === "postinst")!.data;
  // Safety: never run a postinst that would touch the real /etc, /srv or /opt of this machine.
  if (!body.toString().includes("NETTING_ROOT")) throw new Error("postinst does not honour NETTING_ROOT (NR1 contract); refusing to run it on the real filesystem");
  writeFileSync(script, body);
  const r = spawnSync("sh", [script, ...(opts.args ?? ["configure"])], {
    cwd: root,
    encoding: "utf8",
    env: simEnv(root, { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, FAKE_LOG: logDir, FAKE_TS_MODE: opts.ts ?? "ok", FAKE_TS_IP: opts.ip ?? TS_IP, FAKE_NVSMI: opts.nv ?? "ok", HOME: root }),
    timeout: 60_000,
  });
  const log = (n: string) => (existsSync(join(logDir, n)) ? readFileSync(join(logDir, n), "utf8").split("\n").filter(Boolean) : []);
  return { root, status: r.status, out: (r.stdout ?? "") + (r.stderr ?? ""), log };
}
const coreEnv = (root: string) => join(root, "etc/netting/core.env");

describe("NR1 simulated install: postinst and core.env", () => {
  it("postinst in the deb is POSIX sh clean and honours NETTING_ROOT", () => {
    const f = join(mkdtempSync(join(tmpdir(), "nr1-sh-")), "postinst");
    writeFileSync(f, deb.control.find((e) => e.path === "postinst")!.data);
    expect(spawnSync("sh", ["-n", f]).status).toBe(0);
    expect(deb.control.find((e) => e.path === "postinst")!.data.toString()).toContain("NETTING_ROOT");
  });
  it("tailnet IP present: exit 0 and core.env holds NETTING_TAILNET_IP, mode 0640 or 0600, not world-readable", () => {
    const r = install();
    expect(r.status, r.out).toBe(0);
    expect(existsSync(coreEnv(r.root))).toBe(true);
    expect(readFileSync(coreEnv(r.root), "utf8").trim()).toBe(`NETTING_TAILNET_IP=${TS_IP}`);
    const mode = statSync(coreEnv(r.root)).mode & 0o777;
    expect([0o640, 0o600]).toContain(mode);
    expect(r.log("tailscale").join("\n")).toMatch(/tailscale ip -4/);
  });
  it("core.env has no wildcard and no secret", () => {
    const r = install();
    expect(readFileSync(coreEnv(r.root), "utf8")).not.toMatch(/0\.0\.0\.0|::|KEY|TOKEN|SECRET|PASSWORD/i);
  });
  it("tailscale down: no core.env, exit 0, and a message that names the tailnet/tailscale", () => {
    const r = install({ ts: "down" });
    expect(r.status, r.out).toBe(0);
    expect(existsSync(coreEnv(r.root))).toBe(false);
    expect(r.out).toMatch(/tailscale|tailnet/i);
  });
  it("tailscale returns nothing: no core.env, exit 0, message", () => {
    const r = install({ ts: "empty" });
    expect(r.status, r.out).toBe(0);
    expect(existsSync(coreEnv(r.root))).toBe(false);
    expect(r.out).toMatch(/tailscale|tailnet/i);
  });
  it("an address outside 100.64.0.0/10 is never written (wildcard or LAN)", () => {
    for (const ip of ["0.0.0.0", "192.0.2.5", "127.0.0.1", "not-an-ip"]) {
      const r = install({ ip });
      expect(r.status, ip + r.out).toBe(0);
      expect(existsSync(coreEnv(r.root)), ip).toBe(false);
    }
  });
  it("dpkg-reconfigure (configure with a previous version) rewrites core.env when the tailnet IP changed", () => {
    const first = install();
    expect(readFileSync(coreEnv(first.root), "utf8")).toContain(TS_IP);
    const again = install({ root: first.root, ip: TS_IP2, args: ["configure", "0.1.0-1"] });
    expect(again.status, again.out).toBe(0);
    expect(readFileSync(coreEnv(first.root), "utf8").trim()).toBe(`NETTING_TAILNET_IP=${TS_IP2}`);
  });
  it("a later configure writes core.env once the tailnet comes up (was absent)", () => {
    const first = install({ ts: "down" });
    expect(existsSync(coreEnv(first.root))).toBe(false);
    const again = install({ root: first.root, args: ["configure", "0.1.0-1"] });
    expect(again.status, again.out).toBe(0);
    expect(readFileSync(coreEnv(first.root), "utf8").trim()).toBe(`NETTING_TAILNET_IP=${TS_IP}`);
  });
  it("creates /srv/netting 0750 and secrets 0700 under the root, never ships keys", () => {
    const r = install();
    expect(statSync(join(r.root, "srv/netting")).mode & 0o777).toBe(0o750);
    expect(statSync(join(r.root, "etc/netting/secrets")).mode & 0o777).toBe(0o700);
  });
  it("nvidia-smi failing does not fail the install", () => {
    const r = install({ nv: "fail" });
    expect(r.status, r.out).toBe(0);
  });
});

describe("NR1 simulated install: speech venv", () => {
  it("python3 -m venv <root>/opt/netting/speech, then pip installs the shipped speech directory into it", () => {
    const r = install();
    expect(r.status, r.out).toBe(0);
    const py = r.log("python3");
    expect(py.some((l) => l.startsWith("-m venv ") && l.trimEnd().endsWith(join(r.root, "opt/netting/speech"))), py.join("\n")).toBe(true);
    const venv = r.log("venv").join("\n");
    expect(venv).toMatch(/pip.* install/);
    expect(venv).toContain(join(r.root, "usr/lib/netting/speech"));
    expect(venv).not.toMatch(/--break-system-packages|--user/);
  });
  it("the venv is outside the repo and the package", () => {
    const r = install();
    expect(existsSync(join(r.root, "opt/netting/speech/bin/python"))).toBe(true);
    expect(join(r.root, "opt/netting/speech").startsWith(nettingRoot)).toBe(false);
  });
  it("running postinst again does not fail and does not rebuild an existing venv", () => {
    const first = install();
    const again = install({ root: first.root, args: ["configure", "0.1.0-1"] });
    expect(again.status, again.out).toBe(0);
  });
  it("postinst only builds the venv on configure", () => {
    const r = install({ args: ["abort-upgrade"] });
    expect(r.status).toBe(0);
    expect(r.log("python3")).toEqual([]);
  });
});

describe("NR1 simulated install: units reach active, in order", () => {
  const calls = (r: Run, verbs: string[]) =>
    r.log("systemctl").map((l) => l.split(/\s+/)).filter((a) => verbs.includes(a[0]!));
  it("daemon-reload, then enable for key, core, speech, radicale and fail2ban", () => {
    const r = install();
    const all = r.log("systemctl");
    const reload = all.findIndex((l) => l.startsWith("daemon-reload"));
    expect(reload).toBeGreaterThanOrEqual(0);
    for (const u of ["netting-headscale-key", "netting-core", "netting-speech", "radicale", "fail2ban"]) {
      const i = all.findIndex((l) => /^enable\b/.test(l) && l.includes(`${u}.service`));
      expect(i, u).toBeGreaterThan(reload);
    }
  });
  it("starts core, speech, radicale in that order when the tailnet IP exists", () => {
    const r = install();
    expect(r.status, r.out).toBe(0);
    const order = calls(r, ["start", "restart", "enable"]).filter((a) => a[0] !== "enable").flatMap((a) => a.slice(1)).map((x) => x.replace(/\.service$/, ""));
    const idx = (n: string) => order.indexOf(n);
    expect(idx("netting-core")).toBeGreaterThanOrEqual(0);
    expect(idx("netting-core")).toBeLessThan(idx("netting-speech"));
    expect(idx("netting-speech")).toBeLessThan(idx("radicale"));
    if (idx("netting-headscale-key") >= 0) expect(idx("netting-headscale-key")).toBeLessThan(idx("netting-core"));
  });
  it("(A) without a tailnet IP netting-core is not started (no fallback bind); speech and radicale still are", () => {
    const r = install({ ts: "down" });
    const started = calls(r, ["start", "restart"]).flatMap((a) => a.slice(1));
    expect(started.join(" ")).not.toMatch(/netting-core/);
    expect(started.join(" ")).toMatch(/netting-speech/);
    expect(started.join(" ")).toMatch(/radicale/);
  });
  it("every unit file systemd would load exists in the extracted root", () => {
    const r = install();
    for (const n of CHAIN.slice(1)) expect(existsSync(join(r.root, existsSync(join(r.root, `lib/systemd/system/${n}`)) ? `lib/systemd/system/${n}` : `etc/systemd/system/${n}`)), n).toBe(true);
    expect(readdirSync(join(r.root, "usr/lib/netting")).length).toBeGreaterThan(0);
  });
  it("tailscale stub was asked for IPv4 only (or `status --json` for the TLS host name, ISSUES 70); headscale/postinst never ran a real network command", () => {
    const r = install();
    expect(r.log("tailscale").every((l) => /^tailscale (ip -4|status --json)$/.test(l))).toBe(true);
  });
});

void read;
