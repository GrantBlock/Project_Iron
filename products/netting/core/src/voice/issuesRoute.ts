// SPDX-License-Identifier: AGPL-3.0-only
// V5 route (A): POST /api/v1/voice/issues/extract { fileId }, scope `voice`. Reads the file's current bytes from the
// NT06 store (read-only) and uses the caller's NT09 config for the `voice.extract-issues` fallback.
import type { FastifyInstance } from "fastify";
import { HttpError } from "../identity";
import { extractIssues, type IssuesAi } from "./issues";

export interface VoiceIssuesDeps {
  files: { readCurrent(userId: string, id: string): Buffer };
  ai: {
    hasConfig(userId: string): boolean;
    run(who: { userId: string; deviceId: string }, action: "voice.extract-issues", input: unknown, app: string): AsyncIterable<string>;
  };
}

export function registerVoiceIssues(app: FastifyInstance, deps: VoiceIssuesDeps) {
  app.post("/api/v1/voice/issues/extract", async (req) => {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes("voice")) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    const fileId = (req.body as { fileId?: unknown } | undefined)?.fileId;
    if (typeof fileId !== "string" || !fileId) throw new HttpError(400, "bad_request", "fileId must be a string");
    const who = { userId: a.user.id, deviceId: a.device.id };
    const markdown = deps.files.readCurrent(who.userId, fileId).toString("utf8");
    const ai: IssuesAi | undefined = deps.ai.hasConfig(who.userId)
      ? { run: async (r) => { let s = ""; for await (const c of deps.ai.run(who, r.action, r.input, "voice")) s += c; return s; } }
      : undefined;
    return { issues: await extractIssues(markdown, { ai }) };
  });
}
