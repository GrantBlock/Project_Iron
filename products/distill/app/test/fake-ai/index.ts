// SPDX-License-Identifier: AGPL-3.0-only
// The fake AI for T10 (Lydia): fixed answers and a fake Claude endpoint, test support. Contract: test/T10-CONTRACT.md "The fakes".
// No model, no real network: `fakeAiText` is a pure function of the request, `streamFakeAi` writes it as chunks, `startFakeClaude` is a node:http server
// on a free loopback port that stands in for the device's direct Claude connection (same request shape as `POST /ai/run`, key in `x-api-key`).
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

export type FakeAiAction = "summarize" | "extract-actions" | "condense-frag" | "suggest" | "distill-selection";
/** The body of `POST /ai/run` (SPEC "Netting core APIs Distill needs"). `selection` only when the user selected text. */
export interface FakeAiBody { action: FakeAiAction; noteId: string; selection?: string; input: string }

const words = (s: string, n: number) => s.trim().split(/\s+/).slice(0, n).join(" ");
/** What "Distill selection" answers for a selection (a tighter rewrite): its first four words and a full stop. */
export const tighten = (sel: string): string => `${words(sel, 4).replace(/[.,;:]+$/, "")}.`;
/** The tags the fake offers for "Suggest title and tags": seven, so the app has to cut to 5 and put the ones in use first. */
export const FAKE_SUGGESTED_TAGS = ["zeta", "jam", "conveyor", "guide", "line3", "retrofit", "shutdown"];

/** The fixed text for a request: deterministic, so a test can name it. */
export function fakeAiText(b: FakeAiBody): string {
  const src = b.selection && b.selection.trim() ? b.selection : b.input;
  switch (b.action) {
    case "summarize":
      return `FAKE-AI summary of ${b.noteId}: ${words(src, 6)}.`;
    case "extract-actions":
      return "- [ ] Reset side guide to 11-1/4 in at roller 14\n- [ ] Add a 2 in lead-in before the merge\n- [ ] Re-run the jam count for one shift owner: maintenance";
    case "condense-frag":
      return `## Context\nFAKE-AI context of ${b.noteId}\n\n## What was found\n${words(src, 6)}.\n\n## Decisions\n- Keep the guide\n\n## Actions\n- [ ] Check the October change log`;
    case "suggest":
      return `Title: FAKE-AI title for ${b.noteId}\nTags: ${FAKE_SUGGESTED_TAGS.map((t) => `#${t}`).join(" ")}`;
    case "distill-selection":
      return tighten(src);
  }
}
const chunksOf = (t: string): string[] => {
  const n = Math.max(1, Math.ceil(t.length / 3));
  return [t.slice(0, n), t.slice(n, 2 * n), t.slice(2 * n)].filter((c) => c.length > 0);
};
/** Write the text as three chunks, `gap` ms apart, then end (a streamed answer: `text/plain`, chunked). */
export async function streamFakeAi(res: ServerResponse, text: string, gap = 15): Promise<void> {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  for (const c of chunksOf(text)) {
    res.write(c);
    await new Promise((r) => setTimeout(r, gap));
  }
  res.end();
}

export interface FakeAiRequest {
  seq: number;
  /** The JSON body exactly as it arrived (null when it did not parse). */
  body: unknown;
  /** The credential header the request carried: `x-api-key` (Claude) or the Bearer token (core); "" when none. */
  credential: string;
  at: number;
}
export interface FakeClaude {
  /** `http://127.0.0.1:<port>` (what DISTILL_CLAUDE_URL gets); the route is `POST <url>/ai/run`. */
  url: string;
  port: number;
  key: string;
  stop(): Promise<void>;
  /** Every request, oldest first (a request with the wrong key is logged and answered 401). */
  requests(): FakeAiRequest[];
  clear(): void;
  /** While on, every request drops its connection. */
  setDown(down: boolean): void;
  /** Answer every request with this status and no text (0 = normal). */
  setStatus(status: number): void;
  /** Answer each request `ms` late. */
  setDelay(ms: number): void;
  /** T10 review r1: answer every request with this redirect (default 302) to `location`, before looking at the key; null = normal. */
  setRedirect(location: string | null, status?: 301 | 302 | 303 | 307 | 308): void;
}

export async function startFakeClaude(opts: { key?: string } = {}): Promise<FakeClaude> {
  const key = opts.key ?? `FAKE-CLAUDE-KEY-${randomBytes(4).toString("hex")}-NOT-A-REAL-KEY`;
  const log: FakeAiRequest[] = [];
  const sockets = new Set<Socket>();
  let down = false;
  let status = 0;
  let delay = 0;
  let redirect: { location: string; status: number } | null = null;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void (async () => {
        const body: unknown = (() => {
          try {
            return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
          } catch {
            return null;
          }
        })();
        const credential = typeof req.headers["x-api-key"] === "string" ? req.headers["x-api-key"] : "";
        log.push({ seq: log.length + 1, body, credential, at: Date.now() });
        if (down) return void req.socket.destroy();
        if (delay) await new Promise((r) => setTimeout(r, delay));
        if (redirect) return void res.writeHead(redirect.status, { Location: redirect.location }).end();
        if (req.method !== "POST" || req.url !== "/ai/run") return void res.writeHead(404).end();
        if (credential !== key) return void res.writeHead(401).end();
        if (status) return void res.writeHead(status).end();
        const b = body as FakeAiBody;
        await streamFakeAi(res, fakeAiText(b));
      })();
    });
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    key,
    requests: () => log.map((r) => ({ ...r })),
    clear: () => void log.splice(0),
    setDown: (d) => void (down = d),
    setStatus: (s) => void (status = s),
    setDelay: (ms) => void (delay = ms),
    setRedirect: (location, status = 302) => void (redirect = location === null ? null : { location, status }),
    stop: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}
