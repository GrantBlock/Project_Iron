// SPDX-License-Identifier: AGPL-3.0-only
// NR4: install/GUIDE.md is the one install guide (tests first; the guide text is the Coder's).
import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { p, nettingRoot, readDeb } from "./helpers";
import { buildDeb, buildAgentDeb } from "../src/build-deb";

/** origin/netting/run when NR4 tests were written; the docs pointer check compares against this fixed commit. */
const BASE_SHA = "34ba10e434d536525acd96a2c87354d02f5dab41";
const DOC = "docs/setup/netting-host-install.md";

const guide = () => (existsSync(p("GUIDE.md")) ? readFileSync(p("GUIDE.md"), "utf8") : "");

interface Step { n: number; title: string; body: string }
/** A step is a level-2 heading `## Step N. Title` (separator . : or a dash); its body runs to the next level-2 heading. */
function steps(text = guide()): Step[] {
  const out: Step[] = [];
  const parts = text.split(/^(?=## )/m);
  for (const part of parts) {
    const m = /^##\s+Step\s+(\d+)\s*[.:–—-]\s*(.+)\n?/.exec(part);
    if (m) out.push({ n: Number(m[1]), title: m[2]!.trim(), body: part.slice(m[0].length) });
  }
  return out;
}

/** Required sections, in the order the guide must present them. Each key matches one step title. */
const SECTIONS: [string, RegExp][] = [
  ["firmware", /firmware|bios|uefi/i],
  ["ubuntu", /ubuntu/i],
  ["nvidia", /nvidia/i],
  ["clevis", /clevis/i],
  ["raid-key", /raid.*key|key file/i],
  ["router", /router/i],
  ["cloudflare", /cloudflare|\bdns\b/i],
  ["headscale", /headscale/i],
  ["join", /\bjoin/i],
  ["deb", /\.deb|netting-host|netting package/i],
  ["first-run", /first[- ]run/i],
  ["reboot", /reboot/i],
];

function idx(key: string, ss = steps()): number {
  const re = SECTIONS.find(([k]) => k === key)![1];
  return ss.findIndex((s) => re.test(s.title));
}
const body = (key: string) => {
  const ss = steps();
  const i = idx(key, ss);
  return i < 0 ? "" : ss[i]!.body;
};

describe("NR4 guide structure", () => {
  it("GUIDE.md exists and has numbered Step headings 1..N in sequence", () => {
    const ss = steps();
    expect(ss.length, "no `## Step N. Title` headings").toBeGreaterThanOrEqual(SECTIONS.length);
    ss.forEach((s, i) => expect(s.n, `step ${i + 1}`).toBe(i + 1));
  });
  it("every step has a **Check** line", () => {
    const ss = steps();
    expect(ss.length).toBeGreaterThan(0);
    for (const s of ss) expect(s.body, `Step ${s.n} ${s.title}`).toMatch(/^[ \t]*(?:[-*][ \t]+)?\*\*Check\*\*/m);
  });
  it("each required section has a step, each step title serves one section only", () => {
    const ss = steps();
    const found = SECTIONS.map(([k]) => [k, idx(k, ss)] as const);
    for (const [k, i] of found) expect(i, `no step title for ${k}`).toBeGreaterThanOrEqual(0);
    expect(new Set(found.map(([, i]) => i)).size, "a step title matches two sections").toBe(found.length);
  });
  it("sections appear in the required order", () => {
    const ss = steps();
    const order = SECTIONS.map(([k]) => idx(k, ss));
    for (let i = 1; i < order.length; i++) {
      expect(order[i]!, `${SECTIONS[i]![0]} must come after ${SECTIONS[i - 1]![0]}`).toBeGreaterThan(order[i - 1]!);
    }
  });
  it("firmware is first, NVIDIA is before the clevis bind, the reboot test is last", () => {
    const ss = steps();
    expect(idx("firmware", ss)).toBe(0);
    expect(idx("nvidia", ss)).toBeGreaterThanOrEqual(0);
    expect(idx("nvidia", ss)).toBeLessThan(idx("clevis", ss));
    expect(idx("reboot", ss)).toBe(ss.length - 1);
  });
  it("the clevis bind command appears only after the NVIDIA step", () => {
    const ss = steps();
    const n = idx("nvidia", ss);
    expect(n).toBeGreaterThanOrEqual(0);
    for (const s of ss.slice(0, n + 1)) expect(s.body, `Step ${s.n}`).not.toMatch(/clevis luks bind/);
    expect(ss.slice(n + 1).some((s) => /clevis luks bind/.test(s.body))).toBe(true);
  });
});

describe("NR4 guide content per section", () => {
  it("firmware: update first, TPM/PTT, Secure Boot, power on after AC loss", () => {
    const b = body("firmware");
    expect(b).toMatch(/update/i);
    expect(b).toMatch(/TPM/);
    expect(b).toMatch(/PTT/);
    expect(b).toMatch(/Secure Boot/i);
    expect(b).toMatch(/(power|restore).{0,40}(AC|power) (loss|failure)|after (AC|power) loss|restore on AC/i);
    expect(b.search(/update/i), "update comes before the settings").toBeLessThan(b.search(/Secure Boot/i));
  });
  it("Ubuntu: 24.04 and the SPEC 7.1 disk layout, key file on the system disk", () => {
    const b = body("ubuntu");
    expect(b).toMatch(/24\.04/);
    expect(b).toMatch(/500 ?GB/);
    expect(b).toMatch(/EFI/);
    expect(b).toMatch(/\/boot/);
    expect(b).toMatch(/LUKS/);
    expect(b).toMatch(/RAID ?1|md RAID/i);
    expect(b).toMatch(/1 ?TB/);
    expect(b).toMatch(/NVMe/i);
    expect(b).toMatch(/ext4/);
    expect(b).toContain("/srv/netting");
    expect(b).toMatch(/key ?file/i);
    expect(b).toMatch(/system disk/i);
  });
  it("NVIDIA: driver install, Secure Boot MOK enrolment, nvidia-smi, before clevis", () => {
    const b = body("nvidia");
    expect(b).toMatch(/MOK/);
    expect(b).toMatch(/Secure Boot/i);
    expect(b).toMatch(/ubuntu-drivers|nvidia-driver/);
    expect(b).toContain("nvidia-smi");
    expect(b).toMatch(/before/i);
    expect(b).toMatch(/clevis/i);
  });
  it("clevis: TPM2 bind, initramfs, passphrase kept offline", () => {
    const b = body("clevis");
    expect(b).toMatch(/clevis/);
    expect(b).toMatch(/tpm2/i);
    expect(b).toMatch(/initramfs/);
    expect(b).toMatch(/passphrase/i);
    expect(b).toMatch(/offline/i);
  });
  it("RAID key file: key file on the system disk, crypttab, mdstat check", () => {
    const b = body("raid-key");
    expect(b).toMatch(/key ?file/i);
    expect(b).toContain("crypttab");
    expect(b).toContain("/proc/mdstat");
    expect(b).toMatch(/\[UU\]/);
  });
  it("router: reservation, 443/TCP + 3478/UDP, UPnP off, CGNAT check, Nest Wifi Pro and OPNsense", () => {
    const b = body("router");
    expect(b).toMatch(/DHCP reservation/i);
    expect(b).toContain("443/TCP");
    expect(b).toContain("3478/UDP");
    expect(b).toMatch(/UPnP/);
    expect(b).toMatch(/\boff\b|disable/i);
    expect(b).toContain("CGNAT");
    expect(b).toContain("[lan-ip]");
    expect(b).toContain("[public-ip]");
    expect(b).toContain("Nest Wifi Pro");
    expect(b).toContain("OPNsense");
    expect(b).toMatch(/\(A\)/);
  });
  it("Cloudflare DNS: A record, DNS only, no AAAA, CAA for letsencrypt.org, ddclient with a one-zone token kept on the host", () => {
    const b = body("cloudflare");
    expect(b).toMatch(/\bA record/);
    expect(b).toMatch(/DNS only/);
    expect(b).toMatch(/grey cloud|gray cloud/i);
    expect(b).toMatch(/AAAA/);
    expect(b).toMatch(/\bno AAAA|without (an )?AAAA|do not (add|create) (an )?AAAA|delete.*AAAA/i);
    expect(b).toMatch(/CAA/);
    expect(b).toContain("letsencrypt.org");
    expect(b).toContain("ddclient");
    expect(b).toMatch(/API token/i);
    expect(b).toMatch(/one zone|single zone|that zone|only (that|this|the) zone/i);
    expect(b).toMatch(/only on the host|on the host only|never (leaves|leave) the host|not (in|on) the repo/i);
    expect(b).toContain("[headscale-url]");
    expect(b).toContain("[public-ip]");
  });
  it("Headscale: placeholders, config template, tailnet suffix is a <name>.internal pick", () => {
    const b = body("headscale");
    expect(b).toContain("[headscale-url]");
    expect(b).toContain("[tailnet-domain]");
    expect(b).toContain("[lan-ip]");
    expect(b).toContain("<name>.internal");
    expect(b).toContain("/usr/share/netting/headscale-config.yaml.template");
    expect(b).toMatch(/systemctl enable --now headscale/);
    expect(b).toMatch(/headscale users create/);
  });
  it("join: tailscale up against [headscale-url] with tag:host, single-use key", () => {
    const b = body("join");
    expect(b).toMatch(/tailscale up/);
    expect(b).toContain("--login-server https://[headscale-url]");
    expect(b).toContain("tag:host");
    expect(b).toMatch(/preauthkeys create/);
    expect(b).toMatch(/tailscale ip -4/);
  });
  it(".deb: installs netting-host and reconfigures once the tailnet IP exists", () => {
    const b = body("deb");
    expect(b).toMatch(/apt install \.\/netting-host_/);
    expect(b).toContain("dpkg-reconfigure netting-host");
    expect(b).toContain("/etc/netting/core.env");
  });
  it("first-run: loopback setup page, then setup-done", () => {
    const b = body("first-run");
    expect(b).toContain("127.0.0.1");
    expect(b).toContain("/setup");
    expect(b).toContain("/var/lib/netting/setup-done");
  });
  it("reboot test: reboots, checks unlock without a passphrase, services green", () => {
    const b = body("reboot");
    expect(b).toMatch(/reboot/i);
    expect(b).toMatch(/passphrase|unlock/i);
    expect(b).toMatch(/Services/);
    expect(b).toContain("nvidia-smi");
    expect(b).toContain("/proc/mdstat");
  });
});

describe("NR4 key rotation (fixes GUIDE step 6)", () => {
  it("runs /usr/lib/netting/netting-headscale-key as root, not the skipped unit", () => {
    const g = guide();
    expect(g).toMatch(/sudo \/usr\/lib\/netting\/netting-headscale-key/);
    expect(g).not.toMatch(/systemctl (start|restart) netting-headscale-key/);
    expect(g).toMatch(/after setup|setup-done/i);
    expect(g).toMatch(/headscale apikeys expire/);
  });
});

describe("NR4 hygiene: placeholders only", () => {
  const ALLOWED_PLACEHOLDERS = new Set(["headscale-url", "tailnet-domain", "lan-ip", "public-ip", "lan-subnet", "netting-host", "pc-1"]);
  const REQUIRED_PLACEHOLDERS = ["[headscale-url]", "[tailnet-domain]", "[lan-ip]", "[public-ip]"];
  const VENDOR_HOSTS = ["letsencrypt.org", "deb.nodesource.com", "cloudflare.com", "ubuntu.com", "canonical.com", "nvidia.com", "tailscale.com", "headscale.net", "github.com", "example.com", "example.org", "example.net", "dell.com", "hp.com", "lenovo.com", "boxx.com", "opnsense.org", "google.com", "samba.org", "debian.org", "ddclient.net"];
  const noPlaceholders = (t: string) => t.replace(/\[[a-z][a-z0-9-]*\]/g, "");

  it("uses every required placeholder", () => {
    const g = guide();
    for (const ph of REQUIRED_PLACEHOLDERS) expect(g, ph).toContain(ph);
  });
  it("any lower-case [bracket] name is an approved placeholder", () => {
    for (const m of guide().matchAll(/\[([a-z][a-z0-9-]*)\](?!\()/g)) expect(ALLOWED_PLACEHOLDERS.has(m[1]!), `[${m[1]}]`).toBe(true);
  });
  it("IPv4 addresses are only 127.0.0.1 or 100.64.0.0/10 (no RFC 5737 literals; use [lan-ip], [public-ip], [lan-subnet])", () => {
    for (const m of guide().matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.]*\d)/g)) {
      const [a, b] = m[1]!.split(".").map(Number) as [number, number];
      const ok = m[1] === "127.0.0.1" || (a === 100 && b >= 64 && b <= 127);
      expect(ok, `real-looking address ${m[1]}`).toBe(true);
    }
    expect(guide()).not.toMatch(/\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f]{1,4}\b/i);
  });
  it("domains are placeholders or well-known vendor and doc hosts", () => {
    const tld = "com|org|net|io|dev|app|ai|co|me|us|eu|de|uk|info|biz|xyz|cloud|tech|ca|fr|nl|internal|local|home|lan";
    const re = new RegExp(String.raw`(?<![\w/.-])((?:[a-z0-9-]+\.)+(?:${tld}))\b`, "gi");
    for (const m of noPlaceholders(guide()).replace(/<name>\.internal/g, "").matchAll(re)) {
      const h = m[1]!.toLowerCase();
      const ok = VENDOR_HOSTS.some((v) => h === v || h.endsWith("." + v));
      expect(ok, `host ${h}`).toBe(true);
    }
  });
  it("says to pick a <name>.internal and shows no concrete .internal or tailnet name", () => {
    const g = guide();
    expect(g).toContain("<name>.internal");
    expect(g.replace(/<name>\.internal/g, "")).not.toMatch(/[A-Za-z0-9-]+\.internal\b/);
    expect(g).not.toMatch(/\.ts\.net\b/);
  });
  it("no tokens, keys or key-looking blobs", () => {
    const g = guide();
    expect(g).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|tskey-|hskey-|sk-ant-|sk-[A-Za-z0-9]{20,}|cfut_|[A-Za-z0-9+/]{48,}={0,2}/);
    expect(g).not.toMatch(/\b[A-Za-z0-9_-]{32,}\b/);
    expect(g).not.toMatch(/(token|password|secret|api[_-]?key)\s*[=:]\s*["']?[A-Za-z0-9_-]{16,}/i);
    expect(g).not.toMatch(/Authorization: Bearer\s+[A-Za-z0-9_-]{10,}/i);
  });
  it("the Cloudflare token is never put into a command line or the repo", () => {
    const g = guide();
    expect(g).not.toMatch(/(?:password|api_token|CF_API_TOKEN|CLOUDFLARE_API_TOKEN)\s*=\s*[^\s<\[`]/);
    expect(g).toMatch(/\/etc\/ddclient\.conf/);
    expect(g).toMatch(/0600|chmod 600|mode 600/);
  });
});

describe("NR4 units and paths match the built package", () => {
  let packaged = new Set<string>();
  let units = new Set<string>();
  beforeAll(async () => {
    const out = mkdtempSync(join(tmpdir(), "nr4-"));
    for (const build of [buildDeb, buildAgentDeb]) {
      const r = await build({ version: "0.1.0-1", outDir: out });
      for (const e of readDeb(r.path).data) {
        if (!e.path) continue;
        const path = "/" + e.path.replace(/\/$/, "");
        packaged.add(path);
        const m = /\/systemd\/(?:system|user)\/([^/]+\.service)$/.exec(path);
        if (m) units.add(m[1]!);
      }
    }
  }, 120_000);

  /** Third-party packages the guide installs; their units are not in our .deb. */
  const EXTERNAL_UNITS = new Set(["headscale.service", "tailscaled.service", "fail2ban.service", "ddclient.service", "mdmonitor.service"]);
  /** Runtime paths postinst, the units or first-run create (not in the .deb file list). */
  const RUNTIME = new Set([
    "/srv/netting", "/srv/netting/speech", "/srv/netting/caldav",
    "/etc/netting", "/etc/netting/core.env", "/etc/netting/secrets",
    "/etc/netting/secrets/ca.key", "/etc/netting/secrets/session-signing.key", "/etc/netting/secrets/headscale-noise.key",
    "/etc/netting/secrets/headscale-derp.key", "/etc/netting/secrets/headscale-api.key",
    "/var/lib/netting", "/var/lib/netting/setup-done",
    "/opt/netting", "/opt/netting/speech", "/opt/netting/speech/bin/python",
    "/usr/lib/netting", "/usr/lib/netting/speech",
    // NR5 (Planner-approved, ISSUES 65): files the guide writes for postinst to read.
    "/etc/netting/headscale-admin-user", "/etc/netting/lan-subnet",
  ]);

  it("the package and runtime sets are populated (parsed from HOST_FILES and buildDeb)", () => {
    expect(packaged.has("/usr/lib/netting/netting-headscale-key")).toBe(true);
    expect(units.has("netting-core.service")).toBe(true);
  });
  it("every absolute path under /usr/lib/netting, /etc/netting, /opt/netting, /srv/netting, /var/lib/netting exists in the package or runtime set", () => {
    const g = guide();
    const re = /\/(?:usr\/lib|etc|opt|srv|var\/lib)\/netting(?:\/[A-Za-z0-9._-]+)*/g;
    const paths = [...g.matchAll(re)].map((m) => m[0].replace(/[.,;:]+$/, ""));
    expect(paths.length, "guide mentions no Netting paths").toBeGreaterThan(5);
    for (const path of new Set(paths)) {
      expect(packaged.has(path) || RUNTIME.has(path), `${path} is not in the package or runtime set`).toBe(true);
    }
  });
  it("the guide mentions the key rotation script, the core env file and the setup-done marker by their real paths", () => {
    const g = guide();
    for (const path of ["/usr/lib/netting/netting-headscale-key", "/etc/netting/core.env", "/var/lib/netting/setup-done", "/etc/netting/secrets/headscale-api.key"]) expect(g).toContain(path);
  });
  it("every systemd unit named exists in the package or is a known third-party unit", () => {
    const g = guide();
    const named = new Set<string>();
    for (const m of g.matchAll(/\b([a-z][a-z0-9_@-]*\.(?:service|timer|socket|target))\b/g)) named.add(m[1]!);
    for (const m of g.matchAll(/(?:systemctl|journalctl)\b[^\n`]*?(?:enable|disable|start|stop|restart|status|reload|is-active|-u)\s+(?:--?[a-z-]+\s+)*([a-z][a-z0-9_@-]+)(?:\.service)?(?=[\s`.,;)]|$)/g)) named.add(m[1]!.includes(".") ? m[1]! : `${m[1]}.service`);
    expect(named.size, "guide names no units").toBeGreaterThanOrEqual(3);
    for (const u of named) expect(units.has(u) || EXTERNAL_UNITS.has(u), `unit ${u}`).toBe(true);
  });
  it("systemctl commands name no unit that is only a script (netting-headscale-key is a script run as root after setup)", () => {
    expect(guide()).toMatch(/netting-headscale-key/);
    expect(guide()).not.toMatch(/systemctl\s+\S*\s*(?:start|restart)\s+netting-headscale-key/);
  });
  it("the guide ships in the package as GUIDE.md", () => {
    expect(packaged.has("/usr/share/doc/netting-host/GUIDE.md")).toBe(true);
  });
});

describe("NR4 docs pointer", () => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: nettingRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  let base = "";
  beforeAll(() => {
    base = git("show", `${BASE_SHA}:${DOC}`);
  });
  it("docs/setup/netting-host-install.md is the base file plus exactly one line pointing to products/netting/install/GUIDE.md", () => {
    const top = git("rev-parse", "--show-toplevel").trim();
    const cur = readFileSync(join(top, DOC), "utf8");
    const a = base.split("\n"), b = cur.split("\n");
    expect(b.length, "exactly one added line, nothing removed").toBe(a.length + 1);
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    expect(b.slice(i + 1), "rest of the file unchanged").toEqual(a.slice(i));
    expect(b[i]).toContain("products/netting/install/GUIDE.md");
    expect(b[i]!.trim().length).toBeGreaterThan(0);
    expect(b[i], "a pointer line, not a second paragraph").not.toMatch(/\n/);
  });
  it("docs/setup/netting-host-install.md has exactly one pointer line (a link) to products/netting/install/GUIDE.md (ISSUES 67: no diff of all docs/)", () => {
    const top = git("rev-parse", "--show-toplevel").trim();
    const lines = readFileSync(join(top, DOC), "utf8").split("\n").filter((l) => /\]\([^)]*products\/netting\/install\/GUIDE\.md\)/.test(l));
    expect(lines).toHaveLength(1);
  });
});
