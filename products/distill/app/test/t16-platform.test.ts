// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it } from "vitest";
import { desktop } from "../src/platform/desktop";
import { web } from "../src/platform/web";

// T16 acceptance (Lydia, before the code): the recorder is offered, and the transcription host is reached, only through `platform` (SPEC "Tech stack"). Contract:
// test/T16-CONTRACT.md "Platform and bridge". Replies are checked on the way in.
type Bridge = Record<string, unknown>;
const set = (b: Bridge | undefined) => Object.defineProperty(window, "distill", { value: b, configurable: true, writable: true });
afterEach(() => set(undefined));

describe("platform.audio and platform.transcribe exist on both platforms", () => {
  it("desktop and web have audio.status and transcribe.status, start, job", () => {
    for (const p of [desktop, web]) {
      expect(typeof p.audio?.status).toBe("function");
      expect(typeof p.transcribe?.status).toBe("function");
      expect(typeof p.transcribe?.start).toBe("function");
      expect(typeof p.transcribe?.job).toBe("function");
    }
  });
});

describe("audio.status: the mic button is offered only where the bridge declares audio (as the pen)", () => {
  it("{ available: true } for an audio member of version 1", async () => {
    set({ audio: { version: 1 } });
    expect(await desktop.audio.status()).toEqual({ available: true });
  });
  it("no member (the web stub, every older fake), another version or any other shape: { available: false }, never a throw", async () => {
    set({});
    expect(await desktop.audio.status()).toEqual({ available: false });
    for (const bad of [null, "yes", 1, {}, { version: 2 }, { version: "1" }]) {
      set({ audio: bad });
      expect(await desktop.audio.status(), JSON.stringify(bad)).toEqual({ available: false });
    }
    set(undefined);
    expect(await web.audio.status()).toEqual({ available: false });
  });
});

describe("transcribe.status", () => {
  it("returns the bridge's { host, model }, extra keys dropped", async () => {
    set({ transcribe: { status: async () => ({ host: true, model: "parakeet-tdt-0.6b-v3", token: "x" }) } });
    expect(await desktop.transcribe.status()).toEqual({ host: true, model: "parakeet-tdt-0.6b-v3" });
    set({ transcribe: { status: async () => ({ host: true, model: null }) } });
    expect(await desktop.transcribe.status()).toEqual({ host: true, model: null });
  });
  it("no member, a rejection or a wrong shape is { host: false, model: null }: nothing to offer, nothing thrown", async () => {
    set({});
    expect(await desktop.transcribe.status()).toEqual({ host: false, model: null });
    for (const bad of [async () => Promise.reject(new Error("io: gone")), async () => ({ host: "yes", model: 1 }), async () => null, async () => ({ host: true })]) {
      set({ transcribe: { status: bad } });
      expect(await desktop.transcribe.status()).toEqual({ host: false, model: null });
    }
    set(undefined);
    expect(await web.transcribe.status()).toEqual({ host: false, model: null });
  });
});

describe("transcribe.start and job", () => {
  const calls: unknown[][] = [];
  const bridge = (over: Record<string, unknown> = {}) => {
    calls.length = 0;
    set({ transcribe: { status: async () => ({ host: true, model: "m" }), start: async (...a: unknown[]) => (calls.push(["start", ...a]), { jobId: "job-1" }), job: async (...a: unknown[]) => (calls.push(["job", ...a]), { id: "job-1", state: "running", path: "A.assets/x.webm" }), ...over } });
  };
  it("start sends exactly { library, path } and returns { jobId }; extra keys are not passed on", async () => {
    bridge();
    expect(await desktop.transcribe.start({ library: "lib-shared", path: "A.assets/x.webm", token: "t" } as never)).toEqual({ jobId: "job-1" });
    expect(calls).toEqual([["start", { library: "lib-shared", path: "A.assets/x.webm" }]]);
  });
  it("a bad request throws before the bridge: an empty library or path, a path with .. or a backslash or a leading slash", async () => {
    bridge();
    for (const bad of [{ library: "", path: "a.webm" }, { library: "l", path: "" }, { library: "l", path: "../a.webm" }, { library: "l", path: "/a.webm" }, { library: "l", path: "a\\b.webm" }, { library: 1, path: "a" }]) {
      await expect(desktop.transcribe.start(bad as never), JSON.stringify(bad)).rejects.toThrow();
    }
    expect(calls).toEqual([]);
  });
  it("job returns the checked job; a reply that is not a job is refused; an empty id throws before the bridge", async () => {
    bridge();
    expect(await desktop.transcribe.job("job-1")).toEqual({ id: "job-1", state: "running", path: "A.assets/x.webm" });
    await expect(desktop.transcribe.job("")).rejects.toThrow();
    for (const bad of [null, "x", { id: "j", state: "waiting", path: "p" }, { state: "done" }]) {
      bridge({ job: async () => bad });
      await expect(desktop.transcribe.job("job-1"), JSON.stringify(bad)).rejects.toThrow();
    }
  });
  it("a rejection of the bridge is the platform's rejection with its message; no member rejects 'not available' (web: 'not available on web')", async () => {
    bridge({ start: () => Promise.reject(new Error("unavailable: the Netting host has no transcription model")) });
    await expect(desktop.transcribe.start({ library: "l", path: "a.webm" })).rejects.toThrow(/unavailable: .*model/);
    set({});
    await expect(desktop.transcribe.start({ library: "l", path: "a.webm" })).rejects.toThrow(/not available/i);
    set(undefined);
    await expect(web.transcribe.start({ library: "l", path: "a.webm" })).rejects.toThrow(/not available on web/i);
    await expect(web.transcribe.job("j")).rejects.toThrow(/not available on web/i);
  });
});
