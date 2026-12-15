// SPDX-License-Identifier: AGPL-3.0-only
// NR5 round 2 (Hrongar, Planner decisions on review r1): nvidia-uvm loaded at boot, fail2ban filters match
// journal lines with and without the "<host> headscale[pid]:" prefix, Headscale owner written as "name@".
// Placeholders only: 100.64.x.y addresses, user names "alice"/"bob".
import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { p, read, parseIni, readDeb, type Deb, simEnv } from "./helpers";
import { buildDeb } from "../src/build-deb";

// ---------- 1. GPU: nvidia-uvm at boot ----------
describe("NR5 r2: nvidia-uvm is loaded at boot", () => {
  const SRC = "host/modules-load.d/netting-nvidia.conf";
  let deb: Deb;
  beforeAll(async () => {
    const out = mkdtempSync(join(tmpdir(), "nr5r2-deb-"));
    deb = readDeb((await buildDeb({ version: "0.1.0-1", outDir: out })).path);
  }, 120_000);
  it("the source lists nvidia-uvm as the only module", () => {
    const mods = read(SRC).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    expect(mods).toEqual(["nvidia-uvm"]);
  });
  it("the host .deb ships /etc/modules-load.d/netting-nvidia.conf (0644, byte-identical) as a conffile", () => {
    const e = deb.data.find((x) => x.path === "etc/modules-load.d/netting-nvidia.conf");
    expect(e).toBeTruthy();
    expect(e!.mode & 0o777).toBe(0o644);
    expect(e!.data!.toString("utf8")).toBe(read(SRC));
    const conf = deb.control.find((x) => x.path === "conffiles")!.data!.toString("utf8").split("\n");
    expect(conf).toContain("/etc/modules-load.d/netting-nvidia.conf");
  });
  it("speech keeps DeviceAllow=/dev/nvidia* rw", () => {
    expect(parseIni(read("host/systemd/netting-speech.service")).Service!.DeviceAllow).toContain("/dev/nvidia* rw");
  });
});

// ---------- 2. fail2ban filters vs journal lines ----------
function toJs(re: string): RegExp {
  return new RegExp(re.replace(/<HOST>/g, "(?<host>\\d{1,3}(?:\\.\\d{1,3}){3}|[0-9a-fA-F:]+)").replace(/\(\?P</g, "(?<"));
}
const regexes = (f: string) => parseIni(read(f)).Definition!.failregex!.join("\n").split("\n").map((s) => s.trim()).filter(Boolean);
const matcher = (f: string) => (line: string) => { for (const r of regexes(f)) { const m = toJs(r).exec(line); if (m) return m.groups?.host ?? null; } return undefined; };

describe("NR5 r2: netting-headscale filter matches journal MESSAGE-only and prefixed lines", () => {
  const m = matcher("host/fail2ban/filter.d/netting-headscale.conf");
  const msg = "WRN auth failed: invalid preauth key remote_addr=100.64.3.9:51234";
  it("MESSAGE only, with and without a leading timestamp", () => {
    expect(m(msg)).toBe("100.64.3.9");
    expect(m(`2026-12-14T10:00:01Z ${msg}`)).toBe("100.64.3.9");
  });
  it("with the journal prefix '<host> headscale[pid]:', with and without a timestamp", () => {
    expect(m(`boxx headscale[1234]: ${msg}`)).toBe("100.64.3.9");
    expect(m(`boxx headscale[1234]: 2026-12-14T10:00:01Z ${msg}`)).toBe("100.64.3.9");
  });
  it("still ignores successful auth and other warnings in both forms", () => {
    for (const pre of ["", "boxx headscale[1234]: ", "boxx headscale[1234]: 2026-12-14T10:00:01Z "]) {
      expect(m(`${pre}INF auth ok: node registered remote_addr=100.64.3.9:51234`)).toBeUndefined();
      expect(m(`${pre}WRN slow request remote_addr=100.64.3.9:51234`)).toBeUndefined();
      expect(m(`${pre}INF auth ok: user said 'auth failed' remote_addr=100.64.3.9:1`)).toBeUndefined();
    }
  });
});

describe("NR5 r2: netting-tls-flood filter matches journal MESSAGE-only and prefixed lines", () => {
  const m = matcher("host/fail2ban/filter.d/netting-tls-flood.conf");
  const msg = "http: TLS handshake error from 100.64.5.20:40000: EOF";
  it("matches all forms and captures the address", () => {
    for (const pre of ["", "2026/12/14 10:00:01 ", "boxx headscale[1234]: ", "boxx headscale[1234]: 2026/12/14 10:00:01 "]) {
      expect(m(pre + msg), pre).toBe("100.64.5.20");
    }
  });
  it("does not match unrelated lines", () => {
    expect(m("boxx headscale[1234]: 2026/12/14 10:00:01 http: request from 100.64.5.20:40000")).toBeUndefined();
  });
});

// ---------- 3. Headscale owner "name@" ----------
const ACL = "host/headscale/acl.json";
const TAGS = ["tag:host", "tag:pc", "tag:phone"];
const POSTINST = p("host/debian/postinst");
const REAL_NODE = process.execPath;
const STUBS: Record<string, string> = {
  node: `#!/bin/sh\nif [ "$1" = "--version" ]; then echo v22.14.0; exit 0; fi\nexec "${REAL_NODE}" "$@"\n`,
  tailscale: `#!/bin/sh\n[ "$1" = ip ] && echo 100.64.0.7\nexit 0\n`,
  systemctl: `#!/bin/sh\nexit 0\n`,
  python3: `#!/bin/sh\nif [ "$1 $2" = "-m venv" ]; then\n  d="$3"; mkdir -p "$d/bin"\n  printf '#!/bin/sh\\nexit 0\\n' > "$d/bin/python"; cp "$d/bin/python" "$d/bin/pip"; chmod 755 "$d/bin/python" "$d/bin/pip"\nfi\nexit 0\n`,
  "nvidia-smi": `#!/bin/sh\nexit 9\n`,
  getent: `#!/bin/sh\nexit 0\n`,
  adduser: `#!/bin/sh\nexit 0\n`,
  chown: `#!/bin/sh\nexit 0\n`,
  chgrp: `#!/bin/sh\nexit 0\n`,
  "fail2ban-client": `#!/bin/sh\nexit 0\n`,
  install: `#!/bin/sh\nargs=""; skip=0\nfor a in "$@"; do\n  if [ "$skip" = 1 ]; then skip=0; continue; fi\n  case "$a" in -o|-g) skip=1 ;; *) args="$args '$a'" ;; esac\ndone\neval /usr/bin/install $args\n`,
};
function install(admin: string): { root: string; status: number | null; out: string } {
  const root = mkdtempSync(join(tmpdir(), "nr5r2-root-"));
  const bin = mkdtempSync(join(tmpdir(), "nr5r2-bin-"));
  for (const [n, b] of Object.entries(STUBS)) { writeFileSync(join(bin, n), b); chmodSync(join(bin, n), 0o755); }
  mkdirSync(join(root, "etc/netting"), { recursive: true });
  copyFileSync(p(ACL), join(root, "etc/netting/headscale-acl.json"));
  writeFileSync(join(root, "etc/netting/headscale-admin-user"), admin);
  const r = spawnSync("sh", [POSTINST, "configure"], {
    cwd: root, encoding: "utf8", timeout: 60_000,
    env: simEnv(root, { PATH: `${bin}:${dirname(REAL_NODE)}:/usr/bin:/bin`, HOME: root }),
  });
  return { root, status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}
const aclText = (root: string) => readFileSync(join(root, "etc/netting/headscale-acl.json"), "utf8");
const owners = (root: string) => (JSON.parse(aclText(root)) as { tagOwners: Record<string, string[]> }).tagOwners;

describe("NR5 r2: Headscale ACL owner is written as name@ (A: Headscale 0.23+ policy v2)", () => {
  it("a plain name becomes name@ for every tag", () => {
    const r = install("alice\n");
    expect(r.status, r.out).toBe(0);
    for (const t of TAGS) expect(owners(r.root)[t], t).toEqual(["alice@"]);
  }, 30_000);
  it("a name with a trailing @ is accepted and not doubled", () => {
    for (const n of ["bob@", "a.b-c_d@\n"]) {
      const r = install(n);
      expect(r.status, n + r.out).toBe(0);
      const want = n.trim();
      for (const t of TAGS) expect(owners(r.root)[t], n).toEqual([want]);
      expect(aclText(r.root)).not.toContain("@@");
    }
  }, 60_000);
  it("still refuses @ anywhere but the end, a lone @ or a double @", () => {
    for (const n of ["@", "a@b", "@bob", "bob@@", "Bob@"]) {
      const r = install(n);
      expect(r.status, n + r.out).toBe(0);
      expect(aclText(r.root), n).toBe(read(ACL));
      expect(r.out, n).toMatch(/headscale-admin-user/);
    }
  }, 120_000);
});
