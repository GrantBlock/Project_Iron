// SPDX-License-Identifier: AGPL-3.0-only
// NT14 r2 (Lydia): B1 bootstrap deadlock, first-run latch, review nits.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { p, read, parseIni, walkFiles } from "./helpers";
import { createCore } from "../../core/src/server";

const MARKER = "/var/lib/netting/setup-done";
const post = read("host/debian/postinst");
const KEYS = ["ca.key", "session-signing.key", "headscale-api.key"];

describe("NT14 r2 B1: postinst generates secrets, never overwrites", () => {
  it("creates /etc/netting/secrets 0700 and sets a restrictive umask", () => {
    expect(post).toMatch(/install -d[^\n]*-m 0?700[^\n]*\/etc\/netting\/secrets|chmod 0?700 \/etc\/netting\/secrets/);
    expect(post).toMatch(/umask 0?077/);
  });
  for (const k of ["ca.key", "session-signing.key"]) {
    it(`generates ${k} only when absent (guarded by [ -f ... ] ||)`, () => {
      expect(post).toMatch(new RegExp(`\\[ -f [^\\n\\]]*${k.replace(".", "\\.")}[^\\n\\]]* \\] \\|\\|`));
    });
  }
  it("creates an empty headscale-api.key when absent, guarded the same way", () => {
    expect(post).toMatch(/\[ -f [^\n\]]*headscale-api\.key[^\n\]]* \] \|\|/);
  });
  it("chmod 0600 root on every key file; no overwrite of existing files", () => {
    for (const k of KEYS) expect(post).toContain(k);
    expect(post).toMatch(/chmod 0?600/);
    expect(post).toMatch(/chown root:root|chown 0:0/);
    // no unguarded truncating redirect into the secrets dir
    for (const line of post.split("\n")) {
      if (/>\s*\S*\/etc\/netting\/secrets\//.test(line) && !/>>/.test(line)) expect(line).toMatch(/\[ -f|\|\||if /);
    }
    expect(post).not.toMatch(/rm\s+(-\w+\s+)*\S*secrets/);
  });
  it("embeds no key material (hygiene)", () => {
    expect(post).not.toMatch(/-----BEGIN|tskey-/);
  });
});

describe("NT14 r2 B1: Headscale API key oneshot", () => {
  const f = "host/systemd/netting-headscale-key.service";
  it("exists, is Type=oneshot, After=headscale.service, runs apikeys create, skips once done", () => {
    expect(existsSync(p(f))).toBe(true);
    const ini = parseIni(read(f));
    expect(ini.Service!.Type).toEqual(["oneshot"]);
    expect((ini.Unit!.After ?? []).join(" ")).toContain("headscale.service");
    const body = read(f);
    expect(body).toMatch(/headscale apikeys create/);
    expect(body).toMatch(/headscale-api\.key/);
    expect((ini.Unit!.ConditionPathExists ?? []).join(" ")).toMatch(/^!/);
    expect(ini.Service!.RemainAfterExit ?? ["yes"]).toBeTruthy();
  });
  it("core is ordered after it and wants it", () => {
    const core = parseIni(read("host/systemd/netting-core.service"));
    const after = (core.Unit!.After ?? []).join(" ");
    expect(after).toContain("netting-headscale-key.service");
    expect([...(core.Unit!.Wants ?? []), ...(core.Unit!.Requires ?? [])].join(" ")).toContain("netting-headscale-key.service");
    const key = parseIni(read(f));
    expect((key.Unit!.Before ?? []).join(" ")).toContain("netting-core.service");
  });
  it("is packaged and enabled by postinst; the unit carries no key material", () => {
    expect(post).toMatch(/netting-headscale-key/);
    expect(read(f)).not.toMatch(/-----BEGIN|tskey-/);
  });
  it("the credential it writes is not world readable (umask/chmod 0600)", () => {
    expect(read(f)).toMatch(/umask 0?077|chmod 0?600|UMask=0?077/);
  });
});

describe("NT14 r2 B1: first-run enabled only while the marker is absent", () => {
  // State which: ExecStart wrapper script under host/ (any file) OR ConditionPathExists-split units.
  const files = walkFiles(p("host")).filter((x) => !/\.(json|conf|yaml|template)$/.test(x) || /netting/.test(x));
  const mentions = files.filter((x) => { try { return /--first-run/.test(read(x.slice(p("").length + 1))); } catch { return false; } });
  it("--first-run appears somewhere in the host package and the marker path is named with it", () => {
    expect(mentions.length).toBeGreaterThan(0);
    for (const m of mentions) expect(read(m.slice(p("").length + 1))).toContain(MARKER);
  });
  it("no unit passes --first-run unconditionally", () => {
    for (const m of mentions) {
      const rel = m.slice(p("").length + 1);
      const text = read(rel);
      if (!rel.endsWith(".service")) {
        // wrapper: --first-run sits under a marker test
        expect(text).toMatch(/\[ (!|-e|-f)[^\n]*setup-done[^\n]*\]|test [^\n]*setup-done/);
        continue;
      }
      expect((parseIni(text).Unit!.ConditionPathExists ?? []).join(" ")).toContain(MARKER);
    }
  });
  it("the plain netting-core.service ExecStart never hard-codes --first-run without a condition", () => {
    const ini = parseIni(read("host/systemd/netting-core.service"));
    const exec = ini.Service!.ExecStart!.join(" ");
    if (/--first-run/.test(exec)) expect((ini.Unit!.ConditionPathExists ?? []).join(" ")).toContain(MARKER);
  });
  it("/var/lib/netting is writable to core (state dir for the marker)", () => {
    const s = parseIni(read("host/systemd/netting-core.service")).Service!;
    const rw = [...(s.ReadWritePaths ?? []), ...(s.StateDirectory ?? [])].join(" ");
    expect(rw).toMatch(/\/var\/lib\/netting|(^|\s)netting(\s|$)/);
  });
});

describe("NT14 r2 nits", () => {
  it("fail2ban ignoreip includes loopback and the tailnet range in every jail", () => {
    const ini = parseIni(read("host/fail2ban/jail.d/netting.conf"));
    for (const [jail, kv] of Object.entries(ini)) {
      const ig = (kv.ignoreip ?? []).join(" ");
      expect(ig, jail).toContain("127.0.0.1/8");
      expect(ig, jail).toContain("100.64.0.0/10");
    }
  });
  it("prerm stops radicale (and still netting-core) on remove", () => {
    const pre = read("host/debian/prerm");
    expect(pre).toMatch(/stop[^\n]*radicale|radicale[^\n]*stop/);
    expect(pre).toMatch(/netting-core/);
  });
  it("core.env stays free of secrets (hygiene)", () => {
    for (const x of walkFiles(p("host"))) expect(read(x.slice(p("").length + 1))).not.toMatch(/-----BEGIN|tskey-/);
  });
});

// ---- latch (core side) ----
// Names the Coder provides: createCore option `setupMarkerPath?: string`; on the returned core,
// `completeSetup(): Promise<void>` writes that marker (first-run calls it when done).
describe("NT14 r2 first-run completion latch", () => {
  let core: ReturnType<typeof createCore> | undefined;
  afterEach(async () => { await core?.close(); core = undefined; });
  const boot = async (marker: string, firstRun = true) => {
    core = createCore({ dataDir: mkdtempSync(join(tmpdir(), "nt14r2-")), port: 0, host: "127.0.0.1", firstRun, setupMarkerPath: marker } as never);
    await core.listen();
    return core as ReturnType<typeof createCore> & { completeSetup(): Promise<void> };
  };
  const get = (c: ReturnType<typeof createCore>, m = "GET") => c.app.inject({ method: m as "GET", url: "/setup", remoteAddress: "127.0.0.1" });
  const tmpMarker = () => join(mkdtempSync(join(tmpdir(), "nt14m-")), "setup-done");

  it("serves /setup while the marker is absent", async () => {
    const c = await boot(tmpMarker());
    expect((await get(c)).statusCode).toBe(200);
  });
  it("completeSetup writes the marker and /setup is then 404, even for loopback", async () => {
    const m = tmpMarker();
    const c = await boot(m);
    await c.completeSetup();
    expect(existsSync(m)).toBe(true);
    expect((await get(c)).statusCode).toBe(404);
  });
  it("a marker present at boot keeps /setup 404 although firstRun is true", async () => {
    const m = tmpMarker();
    writeFileSync(m, "");
    const c = await boot(m);
    expect((await get(c)).statusCode).toBe(404);
    expect((await c.app.inject({ method: "GET", url: "/api/v1/health" })).statusCode).toBe(200);
  });
  it("completeSetup is idempotent and the latch never reopens", async () => {
    const c = await boot(tmpMarker());
    await c.completeSetup();
    await c.completeSetup();
    for (let i = 0; i < 3; i++) expect((await get(c)).statusCode).toBe(404);
  });
});
