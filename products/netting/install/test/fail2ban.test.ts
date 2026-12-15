// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { p, read, parseIni } from "./helpers";

const JAIL = "host/fail2ban/jail.d/netting.conf";
const FILTER = "host/fail2ban/filter.d/netting-headscale.conf";
const TLS_FILTER = "host/fail2ban/filter.d/netting-tls-flood.conf";

/** Translate a fail2ban failregex (Python) to JS: <HOST> becomes a named group, (?P<x> becomes (?<x>. */
function toJs(re: string): RegExp {
  const js = re.replace(/<HOST>/g, "(?<host>\\d{1,3}(?:\\.\\d{1,3}){3}|[0-9a-fA-F:]+)").replace(/\(\?P</g, "(?<");
  return new RegExp(js);
}
const regexes = () => parseIni(read(FILTER)).Definition!.failregex!.join("\n").split("\n").map((s) => s.trim()).filter(Boolean);
const match = (line: string) => { for (const r of regexes()) { const m = toJs(r).exec(line); if (m) return m.groups?.host ?? null; } return undefined; };

describe("NT14 fail2ban", () => {
  it("jails for Headscale auth failures and TLS flood guard port 443, each with an existing filter", () => {
    const ini = parseIni(read(JAIL));
    for (const [jail, filter] of [["netting-headscale", FILTER], ["netting-tls-flood", TLS_FILTER]] as const) {
      const j = ini[jail];
      expect(j, jail).toBeTruthy();
      expect(j!.enabled).toEqual(["true"]);
      expect(j!.port?.[0]).toMatch(/\b(443|https)\b/);
      expect(j!.filter).toEqual([jail]);
      expect(existsSync(p(filter))).toBe(true);
      expect(Number(j!.maxretry?.[0])).toBeGreaterThan(0);
      expect(j!.bantime?.[0]).toBeTruthy();
      expect(j!.backend).toEqual(["systemd"]);
      expect(j!.journalmatch).toEqual(["_SYSTEMD_UNIT=headscale.service"]);
      expect(j!.logpath).toBeUndefined();
    }
  });
  it("filter is self-contained and defines failregex", () => {
    const d = parseIni(read(FILTER)).Definition!;
    expect(d.failregex?.length).toBeGreaterThan(0);
    expect(d.before).toBeUndefined();
    for (const r of regexes()) { expect(r).toContain("<HOST>"); expect(() => toJs(r)).not.toThrow(); }
  });
  it("matches synthetic failed-auth lines and captures the address", () => {
    expect(match("2026-12-14T10:00:01Z WRN auth failed: invalid preauth key remote_addr=100.64.0.9:51234")).toBe("100.64.0.9");
    expect(match("2026-12-14T10:00:02Z WRN auth failed: unknown machine key remote_addr=100.64.0.77:40000")).toBe("100.64.0.77");
  });
  it("does not match successful auth or unrelated lines", () => {
    expect(match("2026-12-14T10:00:03Z INF auth ok: node registered remote_addr=100.64.0.9:51234")).toBeUndefined();
    expect(match("2026-12-14T10:00:04Z INF auth ok: preauth key accepted remote_addr=100.64.0.9:51234")).toBeUndefined();
    expect(match("2026-12-14T10:00:05Z WRN slow request remote_addr=100.64.0.9:51234")).toBeUndefined();
    expect(match("2026-12-14T10:00:06Z INF auth ok: user said 'auth failed' remote_addr=100.64.0.9:1")).toBeUndefined();
  });
  it("does not ban the host itself", () => {
    const ignore = (parseIni(read(JAIL))["netting-headscale"]!.ignoreip ?? []).join(" ");
    expect(ignore).toContain("127.0.0.1");
  });
});
