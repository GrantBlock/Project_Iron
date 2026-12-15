// SPDX-License-Identifier: AGPL-3.0-only
// NR5 (Lydia, tests first): systemd hardening, Headscale ACL admin owner, fail2ban journal jails and LAN ignoreip,
// and the NR1 review nits (NETTING_ROOT guard, venv failure non-fatal, core.env chmod, node version).
// Placeholders only: 100.64.0.x tailnet IPs, 192.0.2.0/24 and 198.51.100.0/24 (documentation ranges), user "[admin-user]".
import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync, readFileSync, statSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { p, read, parseIni, walkFiles } from "./helpers";

// ---------- 1. systemd hardening ----------
const UNITS = {
  "netting-core": "host/systemd/netting-core.service",
  "netting-speech": "host/systemd/netting-speech.service",
  radicale: "host/systemd/radicale.service",
} as const;
type Name = keyof typeof UNITS;
const svc = (n: Name) => parseIni(read(UNITS[n])).Service!;
const words = (n: Name, k: string) => (svc(n)[k] ?? []).join(" ").split(/\s+/).filter(Boolean);
const on = (n: Name, k: string) => ["yes", "true", "1", "on"].includes((svc(n)[k] ?? [""]).at(-1)!.toLowerCase());
const off = (n: Name, k: string) => !(svc(n)[k] ?? []).length || ["no", "false", "0", "off"].includes(svc(n)[k]!.at(-1)!.toLowerCase());

for (const name of Object.keys(UNITS) as Name[]) {
  describe(`NR5 hardening: ${name}`, () => {
    it("RestrictAddressFamilies allows AF_UNIX AF_INET AF_INET6 (AF_NETLINK only with a justifying comment, core only)", () => {
      const w = words(name, "RestrictAddressFamilies");
      expect(w.some((x) => x.startsWith("~"))).toBe(false);
      for (const f of ["AF_UNIX", "AF_INET", "AF_INET6"]) expect(w, f).toContain(f);
      const extra = w.filter((x) => !["AF_UNIX", "AF_INET", "AF_INET6"].includes(x));
      if (name === "netting-core") {
        expect(extra.filter((x) => x !== "AF_NETLINK")).toEqual([]);
        if (extra.includes("AF_NETLINK")) expect(read(UNITS[name])).toMatch(/^#.*AF_NETLINK/m);
      } else {
        expect(extra).toEqual([]);
      }
    });
    it("ProtectKernelTunables, ProtectKernelModules, ProtectKernelLogs and ProtectControlGroups are on", () => {
      for (const k of ["ProtectKernelTunables", "ProtectKernelModules", "ProtectKernelLogs", "ProtectControlGroups"]) expect(on(name, k), k).toBe(true);
    });
    it("SystemCallFilter=@system-service with SystemCallErrorNumber=EPERM", () => {
      expect(words(name, "SystemCallFilter")).toContain("@system-service");
      expect(svc(name).SystemCallErrorNumber).toEqual(["EPERM"]);
    });
    it("LockPersonality, RestrictRealtime and RestrictSUIDSGID are on", () => {
      for (const k of ["LockPersonality", "RestrictRealtime", "RestrictSUIDSGID"]) expect(on(name, k), k).toBe(true);
    });
    it("keeps the earlier hardening (NoNewPrivileges, ProtectSystem=strict, ProtectHome, PrivateTmp)", () => {
      for (const k of ["NoNewPrivileges", "ProtectHome", "PrivateTmp"]) expect(on(name, k), k).toBe(true);
      expect(svc(name).ProtectSystem).toEqual(["strict"]);
    });
  });
}

describe("NR5 hardening: devices and MemoryDenyWriteExecute", () => {
  it("core and Radicale: PrivateDevices=yes", () => {
    expect(on("netting-core", "PrivateDevices")).toBe(true);
    expect(on("radicale", "PrivateDevices")).toBe(true);
  });
  it("speech (A): not PrivateDevices; DevicePolicy=closed and DeviceAllow only for /dev/nvidia* (rw)", () => {
    expect(on("netting-speech", "PrivateDevices")).toBe(false);
    expect(svc("netting-speech").DevicePolicy).toEqual(["closed"]);
    const allow = svc("netting-speech").DeviceAllow ?? [];
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.some((a) => /^\/dev\/nvidia\*\s+rw\b/.test(a))).toBe(true);
    for (const a of allow) expect(a, a).toMatch(/^\/dev\/nvidia[\w*?-]*\s+r?w?m?$/);
  });
  it("core and speech must not set MemoryDenyWriteExecute (node and python JIT), (A)", () => {
    expect(off("netting-core", "MemoryDenyWriteExecute")).toBe(true);
    expect(off("netting-speech", "MemoryDenyWriteExecute")).toBe(true);
  });
  it("Radicale (A, plain CPython, no JIT) sets MemoryDenyWriteExecute=yes", () => {
    expect(on("radicale", "MemoryDenyWriteExecute")).toBe(true);
  });
  it("Radicale and core have no DeviceAllow (PrivateDevices already closes devices)", () => {
    expect(svc("radicale").DeviceAllow ?? []).toEqual([]);
    expect(svc("netting-core").DeviceAllow ?? []).toEqual([]);
  });
});

// Exposure before NR5 (systemd 255, `systemd-analyze security --offline=yes <unit file>`, recorded by Lydia):
const BEFORE: Record<Name, number> = { "netting-core": 6.0, "netting-speech": 8.3, radicale: 8.3 };
const hasAnalyze = spawnSync("systemd-analyze", ["--version"]).status === 0 &&
  spawnSync("systemd-analyze", ["security", "--offline=yes", "--no-pager", p(UNITS.radicale)], { encoding: "utf8" }).status === 0;
describe.skipIf(!hasAnalyze)("NR5 exposure (systemd-analyze security --offline=yes; skipped where it cannot run: host check)", () => {
  for (const name of Object.keys(UNITS) as Name[]) {
    it(`${name}: overall exposure is lower than before (${BEFORE[name]})`, () => {
      const r = spawnSync("systemd-analyze", ["security", "--offline=yes", "--no-pager", p(UNITS[name])], { encoding: "utf8" });
      const m = /Overall exposure level for [^:]+: ([\d.]+)/.exec((r.stdout ?? "") + (r.stderr ?? ""));
      expect(m, r.stdout + r.stderr).toBeTruthy();
      expect(Number(m![1])).toBeLessThan(BEFORE[name]);
    });
  }
});

// ---------- 2. Headscale ACL ----------
const ACL = "host/headscale/acl.json";
const TAGS = ["tag:host", "tag:pc", "tag:phone"];
describe("NR5 Headscale ACL: real admin owner", () => {
  it("shipped acl.json has no group:admin and no group of any kind", () => {
    const text = read(ACL);
    expect(text).not.toMatch(/group:/);
    const a = JSON.parse(text) as { groups?: Record<string, string[]> };
    expect(Object.keys(a.groups ?? {})).toEqual([]);
  });
  it("shipped tagOwners for tag:host, tag:pc and tag:phone is exactly the [admin-user] placeholder", () => {
    const a = JSON.parse(read(ACL)) as { tagOwners: Record<string, string[]> };
    for (const t of TAGS) expect(a.tagOwners[t], t).toEqual(["[admin-user]"]);
  });
  it("the ACL rules are unchanged (phone and pc reach host:443, host reaches pc)", () => {
    const a = JSON.parse(read(ACL)) as { acls: { src: string[]; dst: string[] }[] };
    expect(a.acls.map((r) => `${r.src} -> ${r.dst}`)).toEqual(["tag:phone -> tag:host:443", "tag:pc -> tag:host:443", "tag:host -> tag:pc:*"]);
  });
});

// ---------- postinst harness (runs host/debian/postinst from source against a temp root) ----------
const POSTINST = p("host/debian/postinst");
const REAL_NODE = process.execPath;
const STUBS = (): Record<string, string> => ({
  node: `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "\${FAKE_NODE_VERSION:-v22.14.0}"; exit 0; fi\nexec "${REAL_NODE}" "$@"\n`,
  tailscale: `#!/bin/sh\necho "tailscale $*" >> "$FAKE_LOG/tailscale"\ncase "$FAKE_TS_MODE" in down) exit 1 ;; esac\n[ "$1" = ip ] && echo "\${FAKE_TS_IP:-100.64.0.7}"\nexit 0\n`,
  systemctl: `#!/bin/sh\necho "$*" >> "$FAKE_LOG/systemctl"\nexit 0\n`,
  python3: `#!/bin/sh\necho "$*" >> "$FAKE_LOG/python3"\nif [ "$1 $2" = "-m venv" ]; then\n  [ "$FAKE_VENV" = fail ] && { echo "The virtual environment was not created successfully because ensurepip is not available" >&2; exit 1; }\n  d="$3"; mkdir -p "$d/bin"\n  printf '#!/bin/sh\\nexit 0\\n' > "$d/bin/python"; cp "$d/bin/python" "$d/bin/pip"; chmod 755 "$d/bin/python" "$d/bin/pip"\nfi\nexit 0\n`,
  "nvidia-smi": `#!/bin/sh\nexit 9\n`,
  getent: `#!/bin/sh\nexit 0\n`,
  adduser: `#!/bin/sh\nexit 0\n`,
  chown: `#!/bin/sh\necho "$*" >> "$FAKE_LOG/chown"\nexit 0\n`,
  chgrp: `#!/bin/sh\nexit 0\n`,
  "fail2ban-client": `#!/bin/sh\necho "$*" >> "$FAKE_LOG/fail2ban"\nexit 0\n`,
  install: `#!/bin/sh\nargs=""; skip=0\nfor a in "$@"; do\n  if [ "$skip" = 1 ]; then skip=0; continue; fi\n  case "$a" in -o|-g) skip=1 ;; *) args="$args '$a'" ;; esac\ndone\neval /usr/bin/install $args\n`,
});

interface Run { root: string; status: number | null; out: string; log: (n: string) => string[] }
interface Opts { root?: string; ts?: "ok" | "down"; ip?: string; venv?: "ok" | "fail"; node?: string; lan?: string | null; admin?: string | null; acl?: boolean; env?: Record<string, string> }

function freshRoot(withAcl = true): string {
  const root = mkdtempSync(join(tmpdir(), "nr5-root-"));
  if (withAcl) {
    mkdirSync(join(root, "etc/netting"), { recursive: true });
    copyFileSync(p(ACL), join(root, "etc/netting/headscale-acl.json"));
  }
  return root;
}
function install(o: Opts = {}): Run {
  const root = o.root ?? freshRoot(o.acl ?? true);
  const bin = mkdtempSync(join(tmpdir(), "nr5-bin-"));
  const logDir = mkdtempSync(join(tmpdir(), "nr5-log-"));
  for (const [n, b] of Object.entries(STUBS())) { writeFileSync(join(bin, n), b); chmodSync(join(bin, n), 0o755); }
  mkdirSync(join(root, "etc/netting"), { recursive: true });
  if (o.lan !== undefined && o.lan !== null) writeFileSync(join(root, "etc/netting/lan-subnet"), o.lan);
  if (o.admin !== undefined && o.admin !== null) writeFileSync(join(root, "etc/netting/headscale-admin-user"), o.admin);
  const r = spawnSync("sh", [POSTINST, "configure"], {
    cwd: root, encoding: "utf8", timeout: 60_000,
    env: {
      PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, NETTING_ROOT: root, NETTING_TEST_ROOT_OK: "1", FAKE_LOG: logDir,
      FAKE_TS_MODE: o.ts ?? "ok", FAKE_TS_IP: o.ip ?? "100.64.0.7", FAKE_VENV: o.venv ?? "ok", FAKE_NODE_VERSION: o.node ?? "v22.14.0", HOME: root, ...(o.env ?? {}),
    },
  });
  const log = (n: string) => (existsSync(join(logDir, n)) ? readFileSync(join(logDir, n), "utf8").split("\n").filter(Boolean) : []);
  return { root, status: r.status, out: (r.stdout ?? "") + (r.stderr ?? ""), log };
}
const aclPath = (r: string) => join(r, "etc/netting/headscale-acl.json");
const override = (r: string) => join(r, "etc/fail2ban/jail.d/netting-lan.local");
const coreEnv = (r: string) => join(r, "etc/netting/core.env");

describe("NR5 harness sanity (passes before and after the Coder)", () => {
  it("the unchanged install path exits 0, writes core.env and starts speech", () => {
    const r = install();
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(coreEnv(r.root), "utf8").trim()).toBe("NETTING_TAILNET_IP=100.64.0.7");
    expect(r.log("systemctl").some((l) => /^(re)?start .*netting-speech\.service/.test(l))).toBe(true);
  });
});

// ---------- 2b. ACL substitution in postinst ----------
describe("NR5 postinst: admin user in the ACL", () => {
  const owners = (root: string) => (JSON.parse(readFileSync(aclPath(root), "utf8")) as { tagOwners: Record<string, string[]> }).tagOwners;
  it("[admin-user] becomes the name from /etc/netting/headscale-admin-user: valid JSON, every tag owned by that user", () => {
    const r = install({ admin: "grant.admin_1\n" });
    expect(r.status, r.out).toBe(0);
    const text = readFileSync(aclPath(r.root), "utf8");
    expect(text).not.toContain("[admin-user]");
    const o = owners(r.root);
    for (const t of TAGS) {
      expect(o[t], t).toHaveLength(1);
      expect(o[t]![0], t).toMatch(/^grant\.admin_1@?$/);
    }
    expect(o["tag:host"]![0]).toBe(o["tag:pc"]![0]);
    expect(text).not.toMatch(/group:/);
  });
  it("accepts names made of a-z 0-9 . _ - only (lower case)", () => {
    for (const n of ["admin", "a.b-c_d", "user0", "x"]) {
      const r = install({ admin: n });
      expect(r.status, n + r.out).toBe(0);
      expect(readFileSync(aclPath(r.root), "utf8"), n).not.toContain("[admin-user]");
      expect(owners(r.root)["tag:host"]![0], n).toMatch(new RegExp(`^${n.replace(/[.]/g, "\\.")}@?$`));
    }
  });
  it("refuses a name outside [a-z0-9._-]+: ACL left with the placeholder, valid JSON, a warning naming the file, exit 0", () => {
    const bad = ["Admin", "a b", "a\"b", "a\\\\b", "a/b", "../x", "a@b", "a;b", "$(id)", "a`b`", "admé", "", "\n", "admin\nother", "a&b", "a|b", "a'b"];
    for (const n of bad) {
      const r = install({ admin: n });
      expect(r.status, JSON.stringify(n) + r.out).toBe(0);
      expect(readFileSync(aclPath(r.root), "utf8"), JSON.stringify(n)).toBe(read(ACL));
      expect(() => JSON.parse(readFileSync(aclPath(r.root), "utf8"))).not.toThrow();
      expect(r.out, JSON.stringify(n)).toMatch(/headscale-admin-user/);
    }
  });
  it("no /etc/netting/headscale-admin-user: ACL left as shipped, exit 0, a note naming the file and the placeholder", () => {
    const r = install();
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(aclPath(r.root), "utf8")).toBe(read(ACL));
    expect(r.out).toMatch(/headscale-admin-user/);
  });
  it("is idempotent and never overwrites an ACL the admin already edited (no placeholder left)", () => {
    const first = install({ admin: "alice" });
    const text = readFileSync(aclPath(first.root), "utf8");
    const again = install({ root: first.root, admin: "bob" });
    expect(again.status, again.out).toBe(0);
    expect(readFileSync(aclPath(first.root), "utf8")).toBe(text);
    expect(owners(first.root)["tag:host"]![0]).toMatch(/^alice@?$/);
  });
  it("a missing ACL file (package not unpacked) does not fail postinst", () => {
    const r = install({ acl: false, admin: "alice" });
    expect(r.status, r.out).toBe(0);
  });
  it("the ACL keeps mode 0644 after substitution (conffile mode)", () => {
    const r = install({ admin: "alice" });
    expect(statSync(aclPath(r.root)).mode & 0o777).toBe(0o644);
  });
});

describe("NR5 GUIDE: admin user, pre-auth key tags and LAN subnet are written by the guide steps", () => {
  const guide = read("GUIDE.md");
  it("writes /etc/netting/headscale-admin-user after creating the Headscale user", () => {
    expect(guide).toMatch(/headscale users create/);
    expect(guide).toContain("/etc/netting/headscale-admin-user");
  });
  it("host pre-auth key carries the tag: preauthkeys create ... --tags tag:host", () => {
    expect(guide).toMatch(/preauthkeys create[^\n]*--tags[ =]tag:host/);
  });
  it("tells the user to put the LAN subnet in /etc/netting/lan-subnet instead of editing the jail", () => {
    expect(guide).toContain("/etc/netting/lan-subnet");
    expect(guide).not.toMatch(/add your LAN subnet to `ignoreip` in/);
  });
});

// ---------- 3. fail2ban ----------
const JAIL = "host/fail2ban/jail.d/netting.conf";
describe("NR5 fail2ban: journal backend, LAN ignoreip", () => {
  const jails = ["netting-headscale", "netting-tls-flood"] as const;
  it("each jail reads the journal: backend=systemd, journalmatch=_SYSTEMD_UNIT=headscale.service, no logpath", () => {
    const ini = parseIni(read(JAIL));
    for (const j of jails) {
      expect(ini[j]!.backend, j).toEqual(["systemd"]);
      expect(ini[j]!.journalmatch, j).toEqual(["_SYSTEMD_UNIT=headscale.service"]);
      expect(ini[j]!.logpath, j).toBeUndefined();
    }
  });
  it("nothing under host/ refers to /var/log/headscale", () => {
    for (const f of walkFiles(p("host"))) expect(readFileSync(f, "utf8"), f).not.toContain("/var/log/headscale");
  });
  it("jails keep port 443, a filter, thresholds and ignoreip with 127.0.0.1/8, ::1 and the tailnet range", () => {
    const ini = parseIni(read(JAIL));
    for (const j of jails) {
      expect(ini[j]!.enabled).toEqual(["true"]);
      expect(ini[j]!.port?.[0]).toMatch(/\b(443|https)\b/);
      expect(ini[j]!.filter).toEqual([j]);
      const ig = (ini[j]!.ignoreip ?? []).join(" ").split(/\s+/);
      for (const x of ["127.0.0.1/8", "::1", "100.64.0.0/10"]) expect(ig, j).toContain(x);
    }
  });
  it("no [lan-subnet] placeholder is left in the shipped jail (the value comes from setup)", () => {
    expect(read(JAIL)).not.toContain("[lan-subnet]");
  });

  const ig = (root: string, jail: string) => (parseIni(readFileSync(override(root), "utf8"))[jail]?.ignoreip ?? []).join(" ").split(/\s+/).filter(Boolean);
  it("valid /etc/netting/lan-subnet: jail.d/netting-lan.local overrides ignoreip in both jails with the shipped list plus the CIDR", () => {
    const r = install({ lan: "192.0.2.0/24\n" });
    expect(r.status, r.out).toBe(0);
    expect(existsSync(override(r.root))).toBe(true);
    for (const j of ["netting-headscale", "netting-tls-flood"]) {
      const list = ig(r.root, j);
      for (const x of ["127.0.0.1/8", "::1", "100.64.0.0/10", "192.0.2.0/24"]) expect(list, j).toContain(x);
      expect(list.filter((x) => /^(192\.0\.2)/.test(x))).toEqual(["192.0.2.0/24"]);
    }
    expect(statSync(override(r.root)).mode & 0o022).toBe(0);
    expect(r.log("fail2ban").some((l) => /reload/.test(l))).toBe(true);
  });
  it("accepts other well-formed private-range CIDRs", () => {
    for (const c of ["10.0.0.0/8", "198.51.100.0/22", "192.0.2.64/26", "172.16.0.0/12"]) {
      const r = install({ lan: c });
      expect(r.status, c + r.out).toBe(0);
      expect(ig(r.root, "netting-headscale"), c).toContain(c);
    }
  });
  it("lan-subnet absent: no override file, the shipped list stays 127.0.0.1/8 ::1 and the tailnet range only", () => {
    const r = install();
    expect(r.status, r.out).toBe(0);
    expect(existsSync(override(r.root))).toBe(false);
    const ini = parseIni(read(JAIL));
    for (const j of ["netting-headscale", "netting-tls-flood"]) expect((ini[j]!.ignoreip ?? []).join(" ").split(/\s+/).sort()).toEqual(["100.64.0.0/10", "127.0.0.1/8", "::1"].sort());
  });
  it("lan-subnet removed later: a stale override is removed on the next configure", () => {
    const first = install({ lan: "192.0.2.0/24" });
    expect(existsSync(override(first.root))).toBe(true);
    rmFile(join(first.root, "etc/netting/lan-subnet"));
    const again = install({ root: first.root });
    expect(again.status, again.out).toBe(0);
    expect(existsSync(override(first.root))).toBe(false);
  });
  it("refuses a malformed CIDR: no override, a warning naming lan-subnet, exit 0", () => {
    const bad = ["0.0.0.0/0", "192.0.2.0", "192.0.2.0/33", "192.0.2.0/7", "192.0.2.256/24", "300.1.1.1/24", "192.0.2.0/-1", "192.0.2.0/024", "192.0.2/24", "192.0.2.0.1/24",
      "192.0.2.0/24 0.0.0.0/0", "192.0.2.0/24\n0.0.0.0/0", "192.0.2.0/24;reboot", "$(id)/24", "`id`/24", "lan.example/24", "::/0", "fe80::/10", "", "\n", " ", "192.0.2.0/24,10.0.0.0/8", "192.0.2.0/ 24", "010.0.0.0/8"];
    for (const c of bad) {
      const r = install({ lan: c });
      expect(r.status, JSON.stringify(c) + r.out).toBe(0);
      expect(existsSync(override(r.root)), JSON.stringify(c)).toBe(false);
      if (c.trim() !== "") expect(r.out, JSON.stringify(c)).toMatch(/lan-subnet/);
    }
  });
  it("an invalid CIDR removes a stale valid override instead of keeping the old range", () => {
    const first = install({ lan: "192.0.2.0/24" });
    expect(existsSync(override(first.root))).toBe(true);
    writeFileSync(join(first.root, "etc/netting/lan-subnet"), "nonsense");
    const again = install({ root: first.root });
    expect(again.status, again.out).toBe(0);
    expect(existsSync(override(first.root))).toBe(false);
  });
  it("the override is not a conffile of the package (postinst owns it)", () => {
    expect(read("host/debian/conffiles")).not.toContain("netting-lan");
  });
});
function rmFile(f: string) { spawnSync("rm", ["-f", f]); }

// ---------- 4. NR1 review nits ----------
describe("NR5 postinst: NETTING_ROOT guard (NR1 nit 1)", () => {
  // Evaluate only the preamble (everything before the main `case "$1" in configure)`), never the install body.
  const text = readFileSync(POSTINST, "utf8");
  const m = /^case "\$1" in\s*\n\s*configure\)/m.exec(text);
  const preamble = () => text.slice(0, m!.index) + '\nprintf "%s" "$R"\n';
  const resolveR = (env: Record<string, string>) => spawnSync("sh", ["-c", preamble()], { encoding: "utf8", env: { PATH: "/usr/bin:/bin", ...env } }).stdout;
  it("script still contains NETTING_ROOT (test contract) and the main case is findable", () => {
    expect(text).toContain("NETTING_ROOT");
    expect(m).toBeTruthy();
  });
  it("NETTING_ROOT alone is ignored: R stays empty", () => {
    expect(resolveR({ NETTING_ROOT: "/tmp/stray" })).toBe("");
  });
  it("NETTING_ROOT with NETTING_TEST_ROOT_OK=0, empty or any value other than 1 is ignored", () => {
    for (const v of ["0", "", "yes", "true", "11"]) expect(resolveR({ NETTING_ROOT: "/tmp/stray", NETTING_TEST_ROOT_OK: v }), v).toBe("");
  });
  it("NETTING_ROOT with NETTING_TEST_ROOT_OK=1 is honoured", () => {
    expect(resolveR({ NETTING_ROOT: "/tmp/simroot", NETTING_TEST_ROOT_OK: "1" })).toBe("/tmp/simroot");
  });
  it("neither set: R is empty (real host)", () => {
    expect(resolveR({})).toBe("");
  });
});

describe("NR5 postinst: venv failure is non-fatal (NR1 nit 2)", () => {
  it("python3 -m venv failing: exit 0, a warning naming venv and dpkg-reconfigure, speech not started", () => {
    const r = install({ venv: "fail", admin: "alice", lan: "192.0.2.0/24" });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/venv/i);
    expect(r.out).toMatch(/dpkg-reconfigure netting-host/);
    const sys = r.log("systemctl");
    expect(sys.filter((l) => /^(re)?start\b/.test(l) && /netting-speech\.(service|path)/.test(l))).toEqual([]);
  });
  it("the rest of the install still happens: core.env, core and radicale restarted, fail2ban reloaded, ACL and jail override written", () => {
    const r = install({ venv: "fail", admin: "alice", lan: "192.0.2.0/24" });
    expect(readFileSync(coreEnv(r.root), "utf8").trim()).toBe("NETTING_TAILNET_IP=100.64.0.7");
    const sys = r.log("systemctl");
    expect(sys.some((l) => /^restart .*netting-core\.service/.test(l))).toBe(true);
    expect(sys.some((l) => /^restart .*radicale\.service/.test(l))).toBe(true);
    expect(r.log("fail2ban").some((l) => /reload/.test(l))).toBe(true);
    expect(readFileSync(aclPath(r.root), "utf8")).not.toContain("[admin-user]");
    expect(existsSync(override(r.root))).toBe(true);
  });
  it("the units are still enabled so a later dpkg-reconfigure only has to start speech", () => {
    const r = install({ venv: "fail" });
    expect(r.log("systemctl").some((l) => /^enable .*netting-speech\.service/.test(l))).toBe(true);
  });
  it("a working venv still starts speech (regression guard)", () => {
    const r = install({ venv: "ok" });
    expect(r.log("systemctl").some((l) => /^restart .*netting-speech\.service/.test(l))).toBe(true);
  });
});

describe("NR5 postinst: core.env is 0600 root:root on every configure (NR1 nit 5)", () => {
  const prep = (mode: number, content = "NETTING_TAILNET_IP=100.64.0.7\n") => {
    const root = freshRoot();
    writeFileSync(coreEnv(root), content);
    chmodSync(coreEnv(root), mode);
    return root;
  };
  it("an unchanged core.env left at 0644 by the old postinst becomes 0600, content untouched, chown root:root called", () => {
    const root = prep(0o644);
    const r = install({ root });
    expect(r.status, r.out).toBe(0);
    expect(statSync(coreEnv(root)).mode & 0o777).toBe(0o600);
    expect(readFileSync(coreEnv(root), "utf8")).toBe("NETTING_TAILNET_IP=100.64.0.7\n");
    expect(r.log("chown").some((l) => /^root:root\s+\S*core\.env$/.test(l))).toBe(true);
  });
  it("0666 and 0640 are tightened as well; a changed IP is still 0600", () => {
    for (const mode of [0o666, 0o640]) {
      const root = prep(mode);
      install({ root });
      expect(statSync(coreEnv(root)).mode & 0o777, mode.toString(8)).toBe(0o600);
    }
    const root = prep(0o644);
    install({ root, ip: "100.64.0.9" });
    expect(readFileSync(coreEnv(root), "utf8").trim()).toBe("NETTING_TAILNET_IP=100.64.0.9");
    expect(statSync(coreEnv(root)).mode & 0o777).toBe(0o600);
  });
  it("tailscale down: the kept core.env is still tightened to 0600 (and not rewritten)", () => {
    const root = prep(0o644, "NETTING_TAILNET_IP=100.64.0.5\n");
    const r = install({ root, ts: "down" });
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(coreEnv(root), "utf8")).toBe("NETTING_TAILNET_IP=100.64.0.5\n");
    expect(statSync(coreEnv(root)).mode & 0o777).toBe(0o600);
  });
  it("no core.env and no tailnet IP: none is created", () => {
    const r = install({ ts: "down" });
    expect(existsSync(coreEnv(r.root))).toBe(false);
  });
});

describe("NR5 postinst: Node version (NR1 nit 4, Planner A pending Grant)", () => {
  it("control Depends is nodejs (>= 22.13), not the looser >= 22", () => {
    const dep = /^Depends:\s*(.*)$/m.exec(read("host/debian/control"))![1]!;
    expect(dep).toMatch(/nodejs \(>= 22\.13\)/);
    expect(dep).not.toMatch(/nodejs \(>= 22\)/);
    expect(dep).toMatch(/python3 \(>= 3\.11\)/);
  });
  it("node older than 22.13 prints a warning naming node and 22.13, and the install still exits 0", () => {
    for (const v of ["v22.12.0", "v22.9.1", "v22.0.0", "v20.19.0", "v18.20.4"]) {
      const r = install({ node: v });
      expect(r.status, v + r.out).toBe(0);
      expect(r.out, v).toMatch(/node/i);
      expect(r.out, v).toContain("22.13");
      expect(r.out, v).toContain(v.replace(/^v/, ""));
    }
  });
  it("22.13 and later print no node warning", () => {
    for (const v of ["v22.13.0", "v22.14.1", "v22.100.0", "v23.0.0", "v24.1.0"]) {
      const r = install({ node: v });
      expect(r.status, v + r.out).toBe(0);
      expect(r.out, v).not.toContain("22.13");
    }
  });
  it("the warning does not stop the rest of the install (core.env written)", () => {
    const r = install({ node: "v22.9.1" });
    expect(existsSync(coreEnv(r.root))).toBe(true);
  });
});
