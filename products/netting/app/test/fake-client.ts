// SPDX-License-Identifier: AGPL-3.0-only
// Fake @netting/client for NT13 tests (A): the app only calls `request`, `revoked` and `events`.
// Synthetic fixtures; placeholders stay placeholders.
import { vi } from "vitest";

export interface Call { method: string; path: string }
export type Mode = "ok" | "network" | "revoked";

export const fixtures = {
  me: { id: "member-1", name: "[member-1]", role: "admin", quotaBytes: 10_000_000_000, createdAt: "2026-12-01T00:00:00Z",
    aiService: { kind: "claude", model: "[model-1]", credentialRef: "[secret-ref]" } },
  nodes: { items: [
    { id: "node-42", userId: "member-1", name: "[pc-1]", kind: "pc", os: "windows", online: true, lastSeen: "2026-12-14T10:00:00Z", path: "direct", capabilities: ["vnc"], scopes: ["status"], pairedAt: "2026-12-01T00:00:00Z" },
    { id: "node-43", userId: "member-1", name: "[pc-2]", kind: "pc", os: "linux", online: false, lastSeen: "2026-12-13T08:00:00Z", capabilities: [], scopes: ["status"], pairedAt: "2026-12-02T00:00:00Z" },
  ] },
  services: { items: [
    { id: "core", name: "Netting core", state: "ok", detail: "running" },
    { id: "headscale", name: "Headscale", state: "ok", detail: "running" },
    { id: "mirror", name: "Mirror", state: "degraded", detail: "one drive dropped" },
  ] },
  users: { items: [
    { id: "member-1", name: "[member-1]", role: "admin", quotaBytes: 10_000_000_000, createdAt: "2026-12-01T00:00:00Z" },
    { id: "member-2", name: "[member-2]", role: "member", quotaBytes: 5_000_000_000, createdAt: "2026-12-03T00:00:00Z" },
  ] },
  quota: { used: 1_500_000_000, limit: 10_000_000_000 },
};

export function makeClient(initial: Mode = "ok") {
  let mode: Mode = initial;
  const calls: Call[] = [];
  const revokedSubs = new Set<(v: boolean) => void>();
  const revoked = { value: false, subscribe: (fn: (v: boolean) => void) => { revokedSubs.add(fn); return () => revokedSubs.delete(fn); } };
  const routes: Record<string, unknown> = {
    "/me": fixtures.me, "/nodes": fixtures.nodes, "/admin/services": fixtures.services,
    "/users": fixtures.users, "/quota": fixtures.quota, "/health": { version: "0.1.0" },
  };
  const request = vi.fn(async (o: { method?: string; path: string }) => {
    calls.push({ method: o.method ?? "GET", path: o.path });
    if (mode === "network") throw Object.assign(new Error("network"), { name: "NettingError", status: 0, code: "network_error" });
    if (mode === "revoked") {
      revoked.value = true; revokedSubs.forEach((f) => f(true));
      throw Object.assign(new Error("revoked"), { name: "NettingError", status: 401, code: "unauthorized" });
    }
    const key = o.path.split("?")[0]!;
    if (!(key in routes)) throw Object.assign(new Error("nf"), { name: "NettingError", status: 404, code: "not_found" });
    return routes[key];
  });
  return {
    request, revoked, setToken: vi.fn(), storage: {}, calls,
    events: { subscribe: vi.fn(() => () => {}) },
    setMode(m: Mode) { mode = m; },
    count(path: string) { return calls.filter((c) => c.path.split("?")[0] === path).length; },
  };
}
export type FakeClient = ReturnType<typeof makeClient>;
