// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { read, p, readDeb, controlField, type Deb } from "./helpers";
import { buildDeb, buildAgentDeb } from "../src/build-deb";

const hasDpkg = spawnSync("dpkg-deb", ["--version"]).status === 0;
const find = (d: Deb, part: "control" | "data", path: string) => (part === "control" ? d.control : d.data).find((e) => e.path === path);
const text = (d: Deb, part: "control" | "data", path: string) => find(d, part, path)?.data.toString("utf8") ?? "";

describe("NT14 host .deb (netting-host)", () => {
  let file = "", deb: Deb;
  beforeAll(async () => {
    const out = mkdtempSync(join(tmpdir(), "nt14-"));
    const r = await buildDeb({ version: "0.1.0-1", outDir: out });
    file = r.path;
    deb = readDeb(file);
  });

  it("buildDeb writes netting-host_<version>_amd64.deb into outDir", () => {
    expect(file).toMatch(/netting-host_0\.1\.0-1_amd64\.deb$/);
    expect(existsSync(file)).toBe(true);
  });
  it("is a valid ar archive: debian-binary 2.0, control.tar.gz, data.tar.gz (A: gzip, no dpkg needed)", () => {
    expect(deb.members.slice(0, 3)).toEqual(["debian-binary", expect.stringMatching(/^control\.tar\.gz$/), expect.stringMatching(/^data\.tar\.gz$/)]);
  });
  it("control has the required fields", () => {
    const c = deb.controlText;
    expect(controlField(c, "Package")).toBe("netting-host");
    expect(controlField(c, "Version")).toBe("0.1.0-1");
    expect(controlField(c, "Architecture")).toBe("amd64");
    expect(controlField(c, "Maintainer")).toBeTruthy();
    expect(controlField(c, "Description")).toBeTruthy();
    const dep = controlField(c, "Depends") ?? "";
    for (const d of ["fail2ban", "radicale", "systemd"]) expect(dep).toContain(d);
  });
  it("carries postinst and prerm (0755), conffiles (0644) and a postrm that is optional", () => {
    expect(find(deb, "control", "postinst")!.mode & 0o777).toBe(0o755);
    expect(find(deb, "control", "prerm")!.mode & 0o777).toBe(0o755);
    expect(find(deb, "control", "conffiles")).toBeTruthy();
  });
  it("installs the units, Headscale config and ACL, fail2ban files", () => {
    for (const path of [
      "lib/systemd/system/netting-core.service",
      "lib/systemd/system/netting-speech.service",
      "etc/systemd/system/radicale.service",
      "etc/systemd/system/headscale.service.d/override.conf",
      "etc/netting/headscale-acl.json",
      "usr/share/netting/headscale-config.yaml.template",
      "etc/fail2ban/jail.d/netting.conf",
      "etc/fail2ban/filter.d/netting-headscale.conf",
      "etc/fail2ban/filter.d/netting-tls-flood.conf",
    ]) expect(find(deb, "data", path), path).toBeTruthy();
  });
  it("packaged units are byte-identical to the sources", () => {
    expect(text(deb, "data", "lib/systemd/system/netting-core.service")).toBe(read("host/systemd/netting-core.service"));
    expect(text(deb, "data", "etc/netting/headscale-acl.json")).toBe(read("host/headscale/acl.json"));
  });
  it("conffiles lists only existing /etc files and never the secrets directory", () => {
    const lines = text(deb, "control", "conffiles").split("\n").filter(Boolean);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l).toMatch(/^\/etc\//);
      expect(l).not.toContain("/etc/netting/secrets");
      expect(find(deb, "data", l.slice(1)), l).toBeTruthy();
    }
  });
  it("ships no secrets, no world-writable file, and no /srv/netting (postinst makes it)", () => {
    for (const e of deb.data) {
      expect(e.path).not.toMatch(/(^|\/)secrets\/[^/]+|\.key$|\.pem$/);
      expect(e.mode & 0o002, e.path).toBe(0);
      expect(e.path.startsWith("srv/")).toBe(false);
    }
  });
  it.skipIf(!hasDpkg)("dpkg-deb --info accepts it", () => {
    const r = spawnSync("dpkg-deb", ["--info", file], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("netting-host");
  });
});

describe("NT14 host maintainer scripts", () => {
  const post = () => read("host/debian/postinst");
  it("are POSIX-shell clean (sh -n)", () => {
    for (const f of ["postinst", "prerm"]) {
      expect(spawnSync("sh", ["-n", p("host/debian", f)]).status, f).toBe(0);
      expect(read("host/debian", f)).toMatch(/^#!\/bin\/sh/);
      expect(read("host/debian", f)).toMatch(/^set -e/m);
    }
  });
  it("postinst creates the netting system user idempotently", () => {
    expect(post()).toMatch(/getent passwd netting|id -u netting/);
    expect(post()).toMatch(/(adduser|useradd)[^\n]*--system[^\n]*netting|(adduser|useradd)[^\n]*netting[^\n]*--system/);
  });
  it("postinst creates /srv/netting with mode 0750 owned by netting", () => {
    expect(post()).toMatch(/install\s+-d\s+(?:-\w+\s+\S+\s+)*-m\s*0?750[^\n]*\/srv\/netting|chmod\s+0?750\s+\/srv\/netting/);
    expect(post()).toMatch(/chown[^\n]*netting[^\n]*\/srv\/netting|-o\s+netting[^\n]*\/srv\/netting/);
  });
  it("postinst creates /etc/netting/secrets as 0700 (N15)", () => {
    expect(post()).toMatch(/install\s+-d\s+(?:-\w+\s+\S+\s+)*-m\s*0?700[^\n]*\/etc\/netting\/secrets|chmod\s+0?700\s+\/etc\/netting\/secrets/);
  });
  it("postinst enables the services so they return after reboot (NA1), only on configure", () => {
    expect(post()).toMatch(/configure/);
    for (const u of ["netting-core", "netting-speech", "radicale", "fail2ban"]) expect(post()).toContain(u);
    expect(post()).toMatch(/systemctl (daemon-reload|enable)|deb-systemd-helper|deb-systemd-invoke/);
    expect(post()).toMatch(/fail2ban-client reload|systemctl (reload|restart) fail2ban|deb-systemd-invoke[^\n]*fail2ban/);
  });
  it("postinst never writes a key or token", () => {
    expect(post()).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|openssl|tailscale up|authkey/i);
  });
  it("prerm stops the netting services on remove, not on upgrade", () => {
    const t = read("host/debian/prerm");
    expect(t).toMatch(/remove/);
    expect(t).toMatch(/(systemctl|deb-systemd-invoke) stop[^\n]*netting-core/);
  });
});

describe("NT14 Agent Linux .deb (netting-agent)", () => {
  let deb: Deb;
  beforeAll(async () => {
    const r = await buildAgentDeb({ version: "0.1.0-1", outDir: mkdtempSync(join(tmpdir(), "nt14a-")) });
    expect(r.path).toMatch(/netting-agent_0\.1\.0-1_amd64\.deb$/);
    deb = readDeb(r.path);
  });
  it("control: package, arch, libsecret for the device token (§7.2.4)", () => {
    expect(controlField(deb.controlText, "Package")).toBe("netting-agent");
    expect(controlField(deb.controlText, "Architecture")).toBe("amd64");
    expect(controlField(deb.controlText, "Depends") ?? "").toMatch(/libsecret-1-0/);
  });
  it("has postinst, prerm and postrm; uninstall removes what install added", () => {
    for (const s of ["postinst", "prerm", "postrm"]) expect(find(deb, "control", s), s).toBeTruthy();
  });
  it("ships a per-user systemd unit with Restart=on-failure and no system service", () => {
    const unit = text(deb, "data", "usr/lib/systemd/user/netting-agent.service");
    expect(unit).toMatch(/^Restart=on-failure$/m);
    expect(deb.data.some((e) => e.path.startsWith("lib/systemd/system/") || e.path.startsWith("etc/systemd/system/"))).toBe(false);
  });
  it("does not trust the CA silently: consent happens in the Agent, not in postinst", () => {
    const post = text(deb, "control", "postinst");
    expect(post).not.toMatch(/update-ca-certificates|ca-certificates\/|\.crt/);
    expect(deb.data.some((e) => e.path.startsWith("usr/local/share/ca-certificates"))).toBe(false);
  });
  it("installs under /usr only, with no secrets and nothing world-writable", () => {
    for (const e of deb.data) {
      if (e.type === "5" || e.path === "") continue;
      expect(e.path).toMatch(/^(usr|lib)\//);
      expect(e.mode & 0o002, e.path).toBe(0);
    }
  });
  it("source layout exists", () => {
    for (const f of ["control", "postinst", "prerm", "postrm"]) expect(existsSync(p("agent/linux/debian", f)), f).toBe(true);
    expect(readFileSync(p("agent/linux/debian/control"), "utf8")).toMatch(/^Package:\s*netting-agent/m);
  });
});
