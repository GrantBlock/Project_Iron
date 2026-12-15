// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { FAKE_MODEL, TRANSCRIPT_MARK, fakeTranscript, transcriptPathOf } from "./fake-transcribe";

// T16 (Lydia): the fake transcription of the fake Netting host, as test support. Green from the start: they define what the fake host does so the other T16 tests can rely
// on it (test/T16-CONTRACT.md "The fake host").
let host: FakeNetting;
const AUDIO = "Shared/Plant/Handbook.assets/audio-2026-12-15-0930.webm";
beforeEach(async () => {
  host = await startFakeNetting();
  host.seed(AUDIO, new Uint8Array([1, 2, 3]));
  host.setJobStepMs(60);
});
afterEach(async () => {
  await host.stop().catch(() => undefined);
});
const call = (route: string, init: RequestInit = {}) => fetch(`${host.url}${route}`, { ...init, headers: { Authorization: `Bearer ${host.token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
const job = async (id: string) => (await (await call(`/jobs/${id}`)).json()) as { id: string; state: string; path: string; transcriptPath?: string };

describe("GET /transcribe/status", () => {
  it("reports the model, or null when none is installed", async () => {
    expect(await (await call("/transcribe/status")).json()).toEqual({ model: FAKE_MODEL });
    host.setTranscribeModel(null);
    expect(await (await call("/transcribe/status")).json()).toEqual({ model: null });
  });
});

describe("POST /transcribe and GET /jobs/{id}", () => {
  it("a job goes queued -> running -> done; the transcript is written beside the audio and read back like any file", async () => {
    const r = await call("/transcribe", { method: "POST", body: JSON.stringify({ path: AUDIO }) });
    expect(r.status).toBe(200);
    const { jobId } = (await r.json()) as { jobId: string };
    expect((await job(jobId)).state).toBe("queued");
    await expect.poll(async () => (await job(jobId)).state, { timeout: 2000 }).toBe("running");
    await expect.poll(async () => (await job(jobId)).state, { timeout: 2000 }).toBe("done");
    const j = await job(jobId);
    expect(j).toMatchObject({ path: AUDIO, transcriptPath: transcriptPathOf(AUDIO) });
    expect(Buffer.from(host.read(transcriptPathOf(AUDIO))!).toString("utf8")).toBe(fakeTranscript(AUDIO));
    expect(fakeTranscript(AUDIO)).toMatch(new RegExp(`^# Transcript of audio-2026-12-15-0930\\.webm\\n\\n\\[00:00\\] ${TRANSCRIPT_MARK}:`));
  });
  it("the change feed carries transcript.done { path, transcriptPath } when the job is done", async () => {
    const ac = new AbortController();
    const res = await fetch(`${host.url}/changes?paths=Shared/Plant`, { headers: { Authorization: `Bearer ${host.token}` }, signal: ac.signal });
    const reader = res.body!.getReader();
    await call("/transcribe", { method: "POST", body: JSON.stringify({ path: AUDIO }) });
    let text = "";
    const dec = new TextDecoder();
    const t0 = Date.now();
    while (!text.includes("transcript.done") && Date.now() - t0 < 3000) {
      const { value, done } = await reader.read();
      if (done) break;
      text += dec.decode(value);
    }
    ac.abort();
    const line = text.split("\n").find((l) => l.startsWith("data:") && l.includes("transcript.done"))!;
    expect(JSON.parse(line.slice(5))).toMatchObject({ type: "transcript.done", path: AUDIO, transcriptPath: transcriptPathOf(AUDIO) });
  });
  it("no model: 409 and no job; an unknown file: 404; an unknown job: 404; every request is logged", async () => {
    host.setTranscribeModel(null);
    expect((await call("/transcribe", { method: "POST", body: JSON.stringify({ path: AUDIO }) })).status).toBe(409);
    host.setTranscribeModel(FAKE_MODEL);
    expect((await call("/transcribe", { method: "POST", body: JSON.stringify({ path: "Shared/Plant/none.webm" }) })).status).toBe(404);
    expect((await call("/jobs/nope")).status).toBe(404);
    expect(host.jobs()).toEqual([]);
    expect(host.transcribeRequests().map((r) => [r.method, r.route])).toEqual([["POST", "/transcribe"], ["POST", "/transcribe"], ["GET", "/jobs/nope"]]);
    host.clearTranscribeRequests();
    expect(host.transcribeRequests()).toEqual([]);
  });
  it("failNextJob: the next job ends failed, with no transcript; the one after is normal", async () => {
    host.failNextJob();
    const { jobId } = (await (await call("/transcribe", { method: "POST", body: JSON.stringify({ path: AUDIO }) })).json()) as { jobId: string };
    await expect.poll(async () => (await job(jobId)).state, { timeout: 3000 }).toBe("failed");
    expect(host.read(transcriptPathOf(AUDIO))).toBeNull();
    const second = (await (await call("/transcribe", { method: "POST", body: JSON.stringify({ path: AUDIO }) })).json()) as { jobId: string };
    await expect.poll(async () => (await job(second.jobId)).state, { timeout: 3000 }).toBe("done");
  });
});
