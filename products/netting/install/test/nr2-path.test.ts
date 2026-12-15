// SPDX-License-Identifier: AGPL-3.0-only
// NR2 r1b (Irileth, A): netting-speech must not restart-loop before setup writes the speech token.
// The service is skipped by ConditionPathExists=; netting-speech.path starts it once the token exists.
import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { parseIni, read, readDeb, simEnv, type Deb } from "./helpers";
import { buildDeb } from "../src/build-deb";

const TOKEN = "/var/lib/netting/speech-ai.token";
const svc = () => parseIni(read("host/systemd/netting-speech.service"));
const path = () => parseIni(read("host/systemd/netting-speech.path"));
const credSource = () => {
  const lc = (svc().Service?.LoadCredential ?? []).find((v) => v.startsWith("speech-ai.token:"));
  return lc?.slice("speech-ai.token:".length);
};

let deb: Deb;
beforeAll(async () => {
  deb = readDeb((await buildDeb({ version: "0.1.0-1", outDir: mkdtempSync(join(tmpdir(), "nr2p-")) })).path);
}, 180_000);

describe("NR2 r1b netting-speech.service", () => {
  it("carries ConditionPathExists= on the token (skipped cleanly, not failed)", () => {
    expect(svc().Unit?.ConditionPathExists).toEqual([TOKEN]);
    expect(svc().Unit?.AssertPathExists).toBeUndefined();
  });
  it("the condition path is the LoadCredential= source", () => {
    expect(credSource()).toBe(TOKEN);
    expect(svc().Unit?.ConditionPathExists?.[0]).toBe(credSource());
  });
  it("keeps the NR1 order: after core, wanted by multi-user", () => {
    expect((svc().Unit?.After ?? []).join(" ").split(/\s+/)).toContain("netting-core.service");
    expect(svc().Install?.WantedBy).toContain("multi-user.target");
  });
});

describe("NR2 r1b netting-speech.path", () => {
  it("watches the LoadCredential= source and starts netting-speech.service", () => {
    expect(path().Path?.PathExists).toEqual([credSource()!]);
    expect(path().Path?.Unit).toEqual(["netting-speech.service"]);
    expect(path().Install?.WantedBy).toEqual(["multi-user.target"]);
  });
  it("is shipped in the host .deb, byte for byte, 0644", () => {
    const e = deb.data.find((x) => x.path === "lib/systemd/system/netting-speech.path");
    expect(e).toBeTruthy();
    expect(e!.data.toString("utf8")).toBe(read("host/systemd/netting-speech.path"));
    expect(e!.mode & 0o777).toBe(0o644);
  });
});

describe("NR2 r1b postinst / prerm", () => {
  function run(): string[] {
    const root = mkdtempSync(join(tmpdir(), "nr2p-root-"));
    for (const e of deb.data) {
      const dest = join(root, e.path);
      if (e.type === "5") { mkdirSync(dest, { recursive: true }); continue; }
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, e.data);
      chmodSync(dest, e.mode & 0o777);
    }
    const bin = mkdtempSync(join(tmpdir(), "nr2p-bin-"));
    const log = mkdtempSync(join(tmpdir(), "nr2p-log-"));
    const stubs: Record<string, string> = {
      systemctl: `#!/bin/sh\necho "$*" >> "$FAKE_LOG/systemctl"\nexit 0\n`,
      tailscale: `#!/bin/sh\necho 100.64.0.7\n`,
      python3: `#!/bin/sh\nif [ "$1 $2" = "-m venv" ]; then mkdir -p "$3/bin"; printf '#!/bin/sh\\nexit 0\\n' > "$3/bin/python"; cp "$3/bin/python" "$3/bin/pip"; chmod 755 "$3/bin/python" "$3/bin/pip"; fi\nexit 0\n`,
      "nvidia-smi": `#!/bin/sh\nexit 9\n`,
      getent: `#!/bin/sh\nexit 0\n`, adduser: `#!/bin/sh\nexit 0\n`, chown: `#!/bin/sh\nexit 0\n`,
      "fail2ban-client": `#!/bin/sh\nexit 0\n`,
      install: `#!/bin/sh\nargs=""; skip=0\nfor a in "$@"; do\n  if [ "$skip" = 1 ]; then skip=0; continue; fi\n  case "$a" in -o|-g) skip=1 ;; *) args="$args '$a'" ;; esac\ndone\neval /usr/bin/install $args\n`,
    };
    for (const [n, b] of Object.entries(stubs)) { writeFileSync(join(bin, n), b); chmodSync(join(bin, n), 0o755); }
    const script = join(root, "postinst.sh");
    const body = deb.control.find((e) => e.path === "postinst")!.data;
    if (!body.toString().includes("NETTING_ROOT")) throw new Error("postinst does not honour NETTING_ROOT");
    writeFileSync(script, body);
    const r = spawnSync("sh", [script, "configure"], {
      cwd: root, encoding: "utf8", timeout: 60_000,
      env: simEnv(root, { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, FAKE_LOG: log, HOME: root }),
    });
    expect(r.status, (r.stdout ?? "") + (r.stderr ?? "")).toBe(0);
    const f = join(log, "systemctl");
    return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean) : [];
  }

  it("postinst enables netting-speech.path after daemon-reload, with the other units", () => {
    const calls = run();
    const reload = calls.findIndex((l) => l.startsWith("daemon-reload"));
    const en = calls.findIndex((l) => /^enable\b/.test(l) && /\bnetting-speech\.path\b/.test(l));
    expect(reload).toBeGreaterThanOrEqual(0);
    expect(en).toBeGreaterThan(reload);
    expect(calls.some((l) => /^enable\b/.test(l) && /\bnetting-speech\.service\b/.test(l))).toBe(true);
  });
  it("NR1 start order unchanged: core, then speech, then radicale", () => {
    const order = run().map((l) => l.split(/\s+/)).filter((a) => a[0] === "start" || a[0] === "restart").flatMap((a) => a.slice(1)).filter((u) => u.endsWith(".service"));
    const i = (n: string) => order.indexOf(`${n}.service`);
    expect(i("netting-core")).toBeGreaterThanOrEqual(0);
    expect(i("netting-core")).toBeLessThan(i("netting-speech"));
    expect(i("netting-speech")).toBeLessThan(i("radicale"));
  });
  it("prerm stops and disables the path unit on remove", () => {
    const prerm = read("host/debian/prerm");
    expect(prerm).toMatch(/systemctl stop [^\n]*netting-speech\.path/);
    expect(prerm).toMatch(/systemctl disable [^\n]*netting-speech\.path/);
  });
});
