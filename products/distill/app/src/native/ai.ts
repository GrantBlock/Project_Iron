// SPDX-License-Identifier: AGPL-3.0-only
// T10: the main process's AI channels (test/T10-CONTRACT.md "The main process"): `distill:ai:status` and `distill:ai:run`.
// Routing (T10-2): a reachable Netting host -> `POST <core>/ai/run` with the device token; else the device's own Claude connection
// (Settings switch on, a key in the credential store, an endpoint configured) -> `POST <claude>/ai/run` with the key in `x-api-key`;
// else no request anywhere. A reachable host whose AI fails is an error and never falls back to Claude (the label the user saw
// would be wrong). The answer is the streamed text read to its end. Nothing is queued for later. No reply, error text or log ever
// holds the key or the token: errors are fixed sentences.
import { join } from "node:path";
import { z } from "zod";
import { aiRunRequestStrict } from "../ai/schema";
import { CLAUDE_ACCOUNT, SETTINGS_FILE, parseSettings } from "../settings/schema";
import type { CredentialStore } from "../settings/store";

/** (A, ISSUES 74) The AI limit: an answer later than this is cut off. */
export const AI_TIMEOUT_MS = 120_000;
/** How long the host probe may take (as T9's status, A). */
export const AI_STATUS_TIMEOUT_MS = 1500;
/** (A) [placeholder, Grant to pick] the most bytes an AI answer may have; a longer one is cut off and the call fails. */
export const AI_REPLY_MAX_BYTES = 4 * 1024 * 1024;

/** An AI failure; the reply's error is `<code>: <message>`. */
export class AiError extends Error {
  constructor(
    public code: "unavailable" | "unauthorized" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

type Handle = <A extends unknown[]>(channel: string, args: z.ZodType<A>, fn: (a: A) => Promise<unknown> | unknown) => void;
type Fs = typeof import("node:fs");

export interface AiDeps {
  handle: Handle;
  fs: Fs;
  settingsDir: string;
  netting: { url: string; token: string } | null;
  claude: { url: string } | null;
  credentials: CredentialStore | null;
  pcName: string;
  aiTimeoutMs?: number;
  fetch?: typeof fetch;
}

const NONE = "no AI service is set up (no Netting host is reachable and the Claude connection in Settings is off or has no key)";
const CORE_DOWN = "the Netting core's AI did not answer";
const CORE_FAILED = (s: number) => `the Netting core's AI failed (it answered ${s})`;
const CORE_LATE = (s: number) => `the Netting core's AI did not answer within ${s} s`;
const CLAUDE_DOWN = "Claude did not answer";
const CLAUDE_FAILED = (s: number) => `Claude failed (it answered ${s})`;
const CLAUDE_LATE = (s: number) => `Claude did not answer within ${s} s`;
const CLAUDE_REFUSED = "Claude refused the key saved in Settings";
const CORE_REDIRECT = "the Netting core's AI answered with a redirect, which Distill does not follow";
const CLAUDE_REDIRECT = "Claude answered with a redirect, which Distill does not follow";
const TOO_LONG = (who: string) => `${who} sent an answer longer than Distill accepts`;

export function registerAi(deps: AiDeps): void {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const limitMs = deps.aiTimeoutMs ?? AI_TIMEOUT_MS;

  /** Online = 2xx or 404 for a file that is not there (T9's probe, never a listing); nothing is sent to `/ai/run`. */
  async function hostUp(): Promise<boolean> {
    const n = deps.netting;
    if (!n) return false;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), AI_STATUS_TIMEOUT_MS);
    try {
      // Review r1 should-fix 4: never followed; a redirect means the host is not up.
      const res = await doFetch(`${n.url}/files/.distill-probe`, { method: "GET", headers: { Authorization: `Bearer ${n.token}`, "X-Distill-PC": deps.pcName }, signal: ac.signal, redirect: "manual" });
      await res.body?.cancel().catch(() => undefined);
      if (res.type === "opaqueredirect") return false;
      return (res.status >= 200 && res.status <= 299) || res.status === 404;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Settings are read at each call (A): switching the connection on takes effect without a restart. */
  function claudeSwitchedOn(): boolean {
    try {
      const r = parseSettings(JSON.parse(deps.fs.readFileSync(join(deps.settingsDir, SETTINGS_FILE), "utf8")) as unknown);
      return r.ok && r.settings.claudeConnection.enabled === true;
    } catch {
      return false;
    }
  }
  async function claudeKey(): Promise<string | null> {
    if (!deps.credentials) return null;
    try {
      const k = await deps.credentials.get(CLAUDE_ACCOUNT);
      return typeof k === "string" && k !== "" ? k : null;
    } catch {
      return null;
    }
  }
  /** The key, when the Claude connection is usable; null otherwise. Never leaves this module except as the x-api-key header. */
  async function claudeReady(): Promise<string | null> {
    if (!deps.claude || !claudeSwitchedOn()) return null;
    return claudeKey();
  }

  /** POST the body; the streamed text read to its end within the limit. `who` names the service in every error. */
  async function post(url: string, headers: Record<string, string>, body: string, who: "core" | "claude"): Promise<string> {
    const ac = new AbortController();
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      ac.abort();
    }, limitMs);
    const secs = Math.max(1, Math.round(limitMs / 1000));
    try {
      let res: Response;
      try {
        // Review r1 should-fix 4: a redirect is never followed (the token or the key would go with it); it is an error naming the service.
        res = await doFetch(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body, signal: ac.signal, redirect: "manual" });
      } catch {
        throw new AiError("unavailable", who === "core" ? (late ? CORE_LATE(secs) : CORE_DOWN) : late ? CLAUDE_LATE(secs) : CLAUDE_DOWN);
      }
      if (res.type === "opaqueredirect" || (res.status >= 300 && res.status <= 399)) {
        await res.body?.cancel().catch(() => undefined);
        throw new AiError("unavailable", who === "core" ? CORE_REDIRECT : CLAUDE_REDIRECT);
      }
      if (who === "claude" && (res.status === 401 || res.status === 403)) {
        await res.body?.cancel().catch(() => undefined);
        throw new AiError("unauthorized", CLAUDE_REFUSED);
      }
      if (res.status < 200 || res.status > 299) {
        await res.body?.cancel().catch(() => undefined);
        throw new AiError("unavailable", who === "core" ? CORE_FAILED(res.status) : CLAUDE_FAILED(res.status));
      }
      const parts: Uint8Array[] = [];
      let total = 0;
      try {
        if (res.body) {
          const reader = res.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > AI_REPLY_MAX_BYTES) {
              ac.abort();
              throw new AiError("invalid", TOO_LONG(who === "core" ? "the Netting core" : "Claude"));
            }
            parts.push(value);
          }
        }
      } catch (e) {
        if (e instanceof AiError) throw e;
        throw new AiError("unavailable", who === "core" ? (late ? CORE_LATE(secs) : CORE_DOWN) : late ? CLAUDE_LATE(secs) : CLAUDE_DOWN);
      }
      const all = new Uint8Array(total);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.byteLength;
      }
      return new TextDecoder().decode(all);
    } finally {
      clearTimeout(timer);
    }
  }

  deps.handle("distill:ai:status", z.tuple([]), async () => {
    const [host, key] = await Promise.all([hostUp().catch(() => false), claudeReady().catch(() => null)]);
    return { host, claude: key !== null };
  });

  deps.handle("distill:ai:run", z.tuple([aiRunRequestStrict]), async ([req]) => {
    const body = JSON.stringify(req.selection !== undefined ? { action: req.action, noteId: req.noteId, selection: req.selection, input: req.input } : { action: req.action, noteId: req.noteId, input: req.input });
    if (deps.netting && (await hostUp())) {
      const text = await post(`${deps.netting.url}/ai/run`, { Authorization: `Bearer ${deps.netting.token}`, "X-Distill-PC": deps.pcName }, body, "core");
      return { service: "core", text };
    }
    const key = await claudeReady();
    if (deps.claude && key !== null) {
      const text = await post(`${deps.claude.url}/ai/run`, { "x-api-key": key }, body, "claude");
      return { service: "claude", text };
    }
    throw new AiError("unavailable", NONE);
  });
}
