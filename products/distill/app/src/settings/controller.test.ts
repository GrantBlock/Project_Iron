// SPDX-License-Identifier: AGPL-3.0-only
// Hrongar's unit tests for review r1 must-fix 1 at the controller: the retry steps, the last answer wins, a Save sends nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Platform } from "../platform/types";
import { LOAD_WAIT_MS, RETRY_STEPS_MS, SettingsController } from "./controller";
import { READ_ONLY_SAVE, READ_ONLY_TAIL, copySettings, defaultSettings } from "./schema";
import type { SettingsLoad } from "./store";

const real = (): SettingsLoad => ({ settings: { ...copySettings(defaultSettings), defaultScope: "local" }, notice: null, claudeKeySet: true });
const prefs = { theme: "light", aura: "sage" } as never;

function platformWith(load: () => Promise<SettingsLoad>) {
  const save = vi.fn(async () => ({ ok: true as const, settings: copySettings(defaultSettings), claudeKeySet: false }));
  const p = { settings: { load: vi.fn(load), save } } as unknown as Platform & { settings: { load: ReturnType<typeof vi.fn>; save: typeof save } };
  return p;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("SettingsController read-only state (review r1 must-fix 1)", () => {
  it("a failed first load is read-only, sends no Save, and is asked again after 3 s, 6 s, 12 s, then every 15 s", async () => {
    const p = platformWith(() => Promise.reject(new Error("EACCES")));
    const c = new SettingsController(p, "failed", prefs);
    c.start();
    expect(c.readOnly).toBe(true);
    const r = await c.save({ settings: copySettings(defaultSettings) });
    expect(r).toEqual({ ok: false, errors: [{ field: "settings", message: READ_ONLY_SAVE }] });
    expect(p.settings.save).not.toHaveBeenCalled();
    let at = 0;
    for (const [i, step] of [...RETRY_STEPS_MS, 15000, 15000].entries()) {
      await vi.advanceTimersByTimeAsync(step - 1);
      expect(p.settings.load, `not before ${at + step} ms`).toHaveBeenCalledTimes(i);
      await vi.advanceTimersByTimeAsync(1);
      expect(p.settings.load).toHaveBeenCalledTimes(i + 1);
      at += step;
    }
    c.stop();
  });

  it("a load the store answered as read-only (its notice) stays read-only; a later good load lifts it and calls onLoaded", async () => {
    let n = 0;
    const p = platformWith(async () => (++n === 1 ? { ...real(), settings: copySettings(defaultSettings), notice: `Settings could not be read (EIO), so the defaults are shown and ${READ_ONLY_TAIL}` } : real()));
    const c = new SettingsController(p, { settings: copySettings(defaultSettings), notice: `x ${READ_ONLY_TAIL}`, claudeKeySet: false }, prefs);
    const loaded = vi.fn();
    c.onLoaded = loaded;
    c.start();
    expect(c.readOnly).toBe(true);
    await c.reload();
    expect(c.readOnly).toBe(true);
    await c.reload();
    expect(c.readOnly).toBe(false);
    expect(c.loadSeq).toBe(1);
    expect(c.state().defaultScope).toBe("local");
    expect(c.state().claudeConnection.keySet).toBe(true);
    expect(loaded).toHaveBeenCalledTimes(1);
    c.stop();
  });

  it("the last answer wins: an older load that answers after a newer one is dropped", async () => {
    let release: (v: SettingsLoad) => void = () => undefined;
    const calls: number[] = [];
    const p = platformWith(() => {
      calls.push(calls.length + 1);
      if (calls.length === 1) return new Promise<SettingsLoad>((r) => (release = r));
      return Promise.resolve(real());
    });
    const c = new SettingsController(p, "failed", prefs);
    c.start();
    const first = c.reload();
    await c.reload();
    expect(c.readOnly).toBe(false);
    release({ settings: copySettings(defaultSettings), notice: null, claudeKeySet: false });
    await first;
    expect(c.state().defaultScope, "the older answer did not overwrite the newer one").toBe("local");
    c.stop();
  });

  it("a retry that does not answer counts as failed after the wait", async () => {
    const p = platformWith(() => new Promise(() => undefined));
    const c = new SettingsController(p, "failed", prefs);
    c.start();
    const r = c.reload();
    await vi.advanceTimersByTimeAsync(LOAD_WAIT_MS);
    await r;
    expect(c.readOnly).toBe(true);
    c.stop();
  });

  it("a Save the store refuses as read-only makes the page read-only too", async () => {
    const p = platformWith(async () => real());
    p.settings.save.mockResolvedValueOnce({ ok: false, errors: [{ field: "settings", message: READ_ONLY_SAVE }] } as never);
    const c = new SettingsController(p, real(), prefs);
    c.start();
    expect(c.readOnly).toBe(false);
    await c.save({ settings: copySettings(defaultSettings) });
    expect(c.readOnly).toBe(true);
    c.stop();
  });
});
