// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT07 clip tests. Synthetic data only; fake secrets are built at runtime. See TEST-CONTRACT.md "NT07".
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { connectAgent, setupMember, addUser, pairDevice, type DevEnv, type AgentLink } from "../devices/helpers";

export { startDevEnv, closeAll, openFeed, sleep, drain, connectAgent, setupMember, addUser, pairDevice, report, type DevEnv, type AgentLink } from "../devices/helpers";

/** Fake AWS-style key, built at runtime so no secret-looking literal sits in the repository. */
export const fakeAwsKey = () => "AKIA" + "IOSFODNN7" + "EXAMPLE";
/** A made-up content string no other code path could produce. */
export const SYN = "synthetic-clip-" + "content-" + "7f3a9c";

export interface FakeClip {
  id: string; deviceId?: string; type?: string; sourceApp?: string; capturedAt?: string;
  content?: string; contentBase64?: string; preview?: string; size?: number; sha256?: string;
  filter?: { status: "clean" | "masked" | "blocked"; reason?: string; rule?: string };
  /** Extra junk the agent should never be able to smuggle through core (blobRef/content in a list answer). */
  blobRef?: string;
}
export const clip = (over: Partial<FakeClip> & { id: string }): FakeClip => ({
  type: "text", sourceApp: "other", capturedAt: "2026-01-01T00:00:00.000Z", content: SYN, preview: "synthetic prev",
  size: 22, sha256: "0".repeat(64), filter: { status: "clean" }, ...over,
});

export interface ClipAgent { commands: any[]; stop(): void }
/**
 * Serve clips.list / clips.pull on an agent link from `clips`. `listWire` lets a test make the agent
 * (mis)behave on the list answer (it may include content / blobRef that core must strip).
 */
export function serveClips(link: AgentLink, clips: FakeClip[]): ClipAgent {
  const a: ClipAgent = { commands: [], stop: () => { stopped = true; } };
  let stopped = false;
  (async () => {
    while (!stopped) {
      let c: any;
      try { c = await link.next((f) => f.type === "command" && String(f.name).startsWith("clips."), 200); } catch { continue; }
      a.commands.push(c);
      if (c.name === "clips.list") link.send({ type: "result", id: c.id, ok: true, data: { items: clips.map((x) => ({ ...x })), nextCursor: null } });
      else if (c.name === "clips.pull") {
        const x = clips.find((k) => k.id === c.args?.clipId);
        if (x) link.send({ type: "result", id: c.id, ok: true, data: { ...x } });
        else link.send({ type: "result", id: c.id, ok: false, error: { code: "not-found", message: "no such clip" } });
      }
    }
  })();
  return a;
}

/** Member with a pc (agent link open and serving `clips`), a phone (has `clips` scope) and a browser (no `clips` scope by default). */
export async function setupClips(env: DevEnv, clips: FakeClip[] = []) {
  const m = await setupMember(env);
  const phone = await pairDevice(env, m.userId, { kind: "phone", name: "[phone-1]", os: "linux" });
  const { link } = await connectAgent(env, m.pc.token);
  link!.send({ type: "heartbeat", report: { cpuPct: 1, ram: { used: 1, total: 2 }, gpus: [], disks: [], appsRunning: [] } });
  const agent = serveClips(link!, clips);
  return { m, phone, link: link!, agent };
}

/** Every byte of every file under `dir` (recursively), as one latin1 string, plus utf8 for text matching. */
export function treeBytes(dir: string): string {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else { const b = readFileSync(p); out.push(b.toString("latin1"), b.toString("utf8")); }
    }
  };
  walk(dir);
  return out.join("\n");
}
