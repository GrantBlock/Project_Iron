// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_DELAY_MS, createAutosave } from "../src/editor/autosave";

// T5 acceptance (Lydia, before the code): the autosave debounce. Contract: test/T5-CONTRACT.md "src/editor/autosave.ts".
// Fake timers, so nothing here sleeps. The measured "<= 1 s on disk" is the e2e (e2e/t5-editor.spec.ts, e2e-electron/).
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const makeSave = () => vi.fn<(text: string) => Promise<void>>(async () => undefined);
const make = (initial = "saved text", save = makeSave()) => ({ save, a: createAutosave({ initial, save }) });

describe("the delay", () => {
  it("is between 200 ms and 900 ms: a burst is not a write per key, and the write plus the disk fit in the 1 s budget (A)", () => {
    expect(AUTOSAVE_DELAY_MS).toBeGreaterThanOrEqual(200);
    expect(AUTOSAVE_DELAY_MS).toBeLessThanOrEqual(900);
  });

  it("saves the last text once, within 1 s of the last change", async () => {
    const { a, save } = make();
    a.change("saved text a");
    await vi.advanceTimersByTimeAsync(100);
    a.change("saved text ab");
    await vi.advanceTimersByTimeAsync(100);
    a.change("saved text abc");
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("saved text abc");
  });

  it("does not save before the delay has passed since the last change", async () => {
    const { a, save } = make();
    a.change("one");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(save).not.toHaveBeenCalled();
    a.change("one two");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("an explicit delayMs is used", async () => {
    const save = makeSave();
    const a = createAutosave({ initial: "x", save, delayMs: 50 });
    a.change("xy");
    await vi.advanceTimersByTimeAsync(49);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("nothing changed, nothing written", () => {
  it("a change to the text already saved never calls save", async () => {
    const { a, save } = make("hello");
    a.change("hello");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    expect(a.dirty).toBe(false);
  });

  it("typing a letter and deleting it again before the delay writes nothing", async () => {
    const { a, save } = make("hello");
    a.change("hellox");
    expect(a.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(50);
    a.change("hello");
    expect(a.dirty).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it("after a save, the same text again writes nothing", async () => {
    const { a, save } = make("hello");
    a.change("hello world");
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    a.change("hello world");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush on a clean document does not call save", async () => {
    const { a, save } = make("hello");
    await a.flush();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("dirty, flush, dispose", () => {
  it("dirty is true from the change until the save has finished", async () => {
    let finish: () => void = () => undefined;
    const save = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const a = createAutosave({ initial: "a", save });
    expect(a.dirty).toBe(false);
    a.change("ab");
    expect(a.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.dirty).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.dirty).toBe(false);
  });

  it("flush saves a pending change at once and resolves after the save", async () => {
    const { a, save } = make("a");
    a.change("ab");
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("ab");
    expect(a.dirty).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("dispose drops the pending timer without saving", async () => {
    const { a, save } = make("a");
    a.change("ab");
    a.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });

  it("a change made while a save is running is saved after it, never two saves at once", async () => {
    const running: string[] = [];
    let concurrent = 0;
    let maxConcurrent = 0;
    const releases: (() => void)[] = [];
    const save = vi.fn((text: string) => {
      running.push(text);
      concurrent++;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      return new Promise<void>((r) =>
        releases.push(() => {
          concurrent--;
          r();
        }),
      );
    });
    const a = createAutosave({ initial: "a", save });
    a.change("ab");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(running).toEqual(["ab"]);
    a.change("abc");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(running).toEqual(["ab"]);
    releases[0]();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(running).toEqual(["ab", "abc"]);
    releases[1]();
    await vi.advanceTimersByTimeAsync(0);
    expect(maxConcurrent).toBe(1);
    expect(a.dirty).toBe(false);
  });

  it("a failed save leaves the document dirty, does not throw out of the timer, and the next change tries again", async () => {
    const save = makeSave();
    save.mockRejectedValueOnce(new Error("offline: disk"));
    const a = createAutosave({ initial: "a", save });
    a.change("ab");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.dirty).toBe(true);
    a.change("abc");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(save).toHaveBeenLastCalledWith("abc");
    expect(a.dirty).toBe(false);
  });

  it("markSaved tells it the text on disk changed (a reload or Keep mine), so that text is no longer a change", async () => {
    const { a, save } = make("a");
    a.markSaved("theirs");
    a.change("theirs");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    a.change("theirs plus");
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(save).toHaveBeenCalledWith("theirs plus");
  });
});
