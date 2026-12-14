// SPDX-License-Identifier: AGPL-3.0-only
// NT11 r2 B1: core only connects (bridge, proxy, probes) to tailnet addresses: IPv4 100.64.0.0/10 or
// IPv6 fd7a:115c:a1e0::/48 (A). Hostnames, loopback, link-local, private and multicast are refused.
// `extra` holds exact hosts from the test-only `testAllowTargets` hook (honoured only with testHook).
import { isIP } from "node:net";

export type TargetCheck = (host: string) => boolean;

export function isTailnetAddress(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const v = isIP(h);
  if (v === 4) {
    const [a, b] = h.split(".").map(Number);
    return a === 100 && b >= 64 && b <= 127;
  }
  if (v === 6) return h.startsWith("fd7a:115c:a1e0:");
  return false;
}

export function targetCheck(extra: readonly string[] = []): TargetCheck {
  const allow = new Set(extra.map((x) => x.toLowerCase()));
  return (host) => typeof host === "string" && (isTailnetAddress(host) || allow.has(host.trim().toLowerCase()));
}
