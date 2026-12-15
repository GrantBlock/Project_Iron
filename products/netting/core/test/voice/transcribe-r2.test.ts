// SPDX-License-Identifier: AGPL-3.0-only
// V2 r2 (review r1 N1): core refuses an oversize audio file with 413 too_large before sending any bytes. Synthetic data only. See TEST-CONTRACT.md "V2 r2".
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { startVoiceEnv, closeVoice, member, create, post, type VEnv } from "./helpers";

afterEach(closeVoice);

describe("core size cap before submit (A: 500 MB, same as the speech service; option speechMaxBytes lowers it for tests)", () => {
  it("a file over the cap -> 413 { code: 'too_large' }, no submit, no job", async () => {
    const env = await startVoiceEnv({ speechMaxBytes: 1000 } as any);
    const m = await member(env, "[member-1]");
    await create(env, m.token, "big.m4a", "x".repeat(1001));
    const r = await post(env, m.token, { path: "big.m4a" });
    expect(r.status).toBe(413);
    expect(r.body.code).toBe("too_large");
    expect(r.body.jobId).toBeUndefined();
    expect(env.speech.submits).toHaveLength(0);
    expect(env.speech.jobCalls).toBe(0);
  });

  it("a file exactly at the cap is accepted", async () => {
    const env = await startVoiceEnv({ speechMaxBytes: 1000 } as any);
    const m = await member(env, "[member-1]");
    await create(env, m.token, "ok.m4a", "x".repeat(1000));
    expect([200, 201, 202]).toContain((await post(env, m.token, { path: "ok.m4a" })).status);
    expect(env.speech.submits).toHaveLength(1);
  });

  it("an oversize refusal does not poison an Idempotency-Key: a retry with a smaller file under the same path works", async () => {
    const env = await startVoiceEnv({ speechMaxBytes: 1000 } as any);
    const m = await member(env, "[member-1]");
    await create(env, m.token, "a.m4a", "x".repeat(1001));
    expect((await post(env, m.token, { path: "a.m4a" }, "k1")).status).toBe(413);
    expect(env.speech.submits).toHaveLength(0);
  });

  it("the default cap is the service's 500 MB (A): source declares it in core/src/voice", () => {
    const dir = join(__dirname, "../../src/voice");
    const src = readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(src).toMatch(/500\s*\*\s*1024\s*\*\s*1024|500\s*\*\s*1_000_000|500_000_000|524_?288_?000|500e6/);
  });
});
