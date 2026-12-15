// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { p, read, parseIni } from "./helpers";

const UNITS = {
  "netting-core": "host/systemd/netting-core.service",
  "netting-speech": "host/systemd/netting-speech.service",
  radicale: "host/systemd/radicale.service",
} as const;
const HEADSCALE = "host/systemd/headscale.service.d/override.conf";

describe("NT14 systemd units", () => {
  for (const [name, file] of Object.entries(UNITS)) {
    describe(name, () => {
      it("exists with [Unit] [Service] [Install]", () => {
        expect(existsSync(p(file))).toBe(true);
        const ini = parseIni(read(file));
        expect(ini.Unit && ini.Service && ini.Install).toBeTruthy();
      });
      it("restarts on failure, runs as the dedicated netting user, starts at boot", () => {
        const ini = parseIni(read(file));
        expect(ini.Service!.Restart).toEqual(["on-failure"]);
        expect(ini.Service!.User).toEqual(["netting"]);
        expect(ini.Service!.NoNewPrivileges).toEqual(["true"]);
        expect(ini.Install!.WantedBy).toContain("multi-user.target");
        expect((ini.Unit!.After ?? []).join(" ")).toContain("network-online.target");
        expect(ini.Service!.ExecStart?.length).toBe(1);
      });
      it("never binds 0.0.0.0 or ::, and carries no inline secrets", () => {
        const text = read(file);
        const exec = parseIni(text).Service!.ExecStart!.join(" ");
        expect(exec).not.toMatch(/0\.0\.0\.0|\[::\]|(^|\s)::(\s|$|:)/);
        const env = (parseIni(text).Service!.Environment ?? []).join("\n");
        expect(env).not.toMatch(/KEY|TOKEN|SECRET|PASSWORD/i);
      });
      it("secrets only via LoadCredential= from /etc/netting/secrets (N15)", () => {
        const creds = parseIni(read(file)).Service!.LoadCredential ?? [];
        for (const c of creds) expect(c).toMatch(/^[\w.-]+:\/etc\/netting\/secrets\/[\w.-]+$/);
      });
    });
  }

  describe("netting-core specifics", () => {
    const svc = () => parseIni(read(UNITS["netting-core"])).Service!;
    it("loads CA key, session-signing key and Headscale API key as credentials", () => {
      const creds = (svc().LoadCredential ?? []).join("\n");
      expect(creds).toMatch(/\/etc\/netting\/secrets\/ca\.key/);
      expect(creds).toMatch(/\/etc\/netting\/secrets\/session-signing\.key/);
      expect(creds).toMatch(/\/etc\/netting\/secrets\/headscale-api\.key/);
    });
    it("ExecStart binds the tailnet IP (variable) and 127.0.0.1 only", () => {
      const exec = svc().ExecStart![0]!;
      const binds = [...exec.matchAll(/--bind[ =](\S+)/g)].map((m) => m[1]!);
      expect(binds.length).toBe(2);
      expect(binds).toContain("127.0.0.1:443");
      expect(binds).toContain("${NETTING_TAILNET_IP}:443");
      expect(exec).not.toMatch(/0\.0\.0\.0|\[::\]/);
    });
    it("can bind 443 as a non-root user and keeps data under /srv/netting", () => {
      expect((svc().AmbientCapabilities ?? []).join(" ")).toContain("CAP_NET_BIND_SERVICE");
      expect(read(UNITS["netting-core"])).toContain("/srv/netting");
    });
    it("tailnet IP comes from an environment file, not a hard-coded address", () => {
      expect(svc().EnvironmentFile?.join(" ")).toMatch(/\/etc\/netting\/[\w.-]+\.env/);
      expect(read(UNITS["netting-core"])).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b(?<!127\.0\.0\.1)/);
    });
  });

  describe("radicale", () => {
    it("listens on loopback only", () => {
      const exec = parseIni(read(UNITS.radicale)).Service!.ExecStart![0]!;
      expect(exec).toMatch(/127\.0\.0\.1:\d+/);
    });
  });

  describe("headscale override", () => {
    it("restarts on failure and gets its secrets by LoadCredential from /etc/netting/secrets", () => {
      expect(existsSync(p(HEADSCALE))).toBe(true);
      const svc = parseIni(read(HEADSCALE)).Service!;
      expect(svc.Restart).toEqual(["on-failure"]);
      expect((svc.LoadCredential ?? []).length).toBeGreaterThan(0);
      for (const c of svc.LoadCredential!) expect(c).toMatch(/:\/etc\/netting\/secrets\//);
    });
  });
});
