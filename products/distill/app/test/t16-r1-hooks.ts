// SPDX-License-Identifier: AGPL-3.0-only
// Review r1 test hooks (Lydia): `page.addInitScript(installR1)` AFTER the other fakes. It watches the real microphone streams and recorders the page makes (so a test can read each
// track's readyState and make a device "go away"), counts the calls to getUserMedia, counts `store.read` calls of the bridge and can make the next `store.create` calls fail (the
// bridge's store is the T4 fake's; on the web build there is no bridge store and those parts do nothing). Self-contained: it is serialised by Playwright.
import type { Frame, Page } from "@playwright/test";

export function installR1(): void {
  const w = window as unknown as { distill?: { store?: Record<string, (...a: any[]) => Promise<unknown>> }; __r1?: unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const streams: MediaStream[] = [];
  const recorders: MediaRecorder[] = [];
  let gum = 0;
  const reads: Record<string, number> = {};
  let failCreates = 0;
  const failedCreates: string[] = [];
  const md = navigator.mediaDevices;
  const realGet = md.getUserMedia.bind(md);
  md.getUserMedia = (async (c?: MediaStreamConstraints) => {
    gum++;
    const s = await realGet(c);
    streams.push(s);
    return s;
  }) as typeof md.getUserMedia;
  const RealRec = window.MediaRecorder;
  if (RealRec) {
    const Wrapped = function (this: unknown, ...a: ConstructorParameters<typeof MediaRecorder>) {
      const r = new RealRec(...a);
      recorders.push(r);
      return r;
    } as unknown as typeof MediaRecorder;
    Wrapped.prototype = RealRec.prototype;
    Wrapped.isTypeSupported = RealRec.isTypeSupported.bind(RealRec);
    window.MediaRecorder = Wrapped;
  }
  const store = w.distill?.store;
  if (store) {
    const read = store.read?.bind(store);
    const create = store.create?.bind(store);
    if (read) store.read = (async (lib: string, p: string, ...rest: unknown[]) => {
      reads[p] = (reads[p] ?? 0) + 1;
      return read(lib, p, ...rest);
    }) as never;
    if (create) store.create = (async (lib: string, p: string, ...rest: unknown[]) => {
      if (failCreates > 0 && /\.(m4a|webm|ogg)$/i.test(p)) {
        failCreates--;
        failedCreates.push(p);
        throw Object.assign(new Error("offline: the host did not answer"), { code: "offline" });
      }
      return create(lib, p, ...rest);
    }) as never;
  }
  const tracks = () => streams.flatMap((s) => s.getTracks());
  const api = {
    states: () => tracks().map((t) => t.readyState),
    streams: () => streams.length,
    gum: () => gum,
    /** The device goes away: the track's own `ended` event (it stays "live" until the page stops it, as in the page's own handling). */
    endTrack: () => void tracks().forEach((t) => t.dispatchEvent(new Event("ended"))),
    /** The recorder reports an error. */
    recorderError: () => void recorders.at(-1)?.dispatchEvent(new Event("error")),
    /** The recorder stops by itself (a device that went away): the page was not told through the app. */
    recorderStops: () => void (recorders.at(-1)?.state !== "inactive" && recorders.at(-1)?.stop()),
    hide: () => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    pagehide: () => window.dispatchEvent(new Event("pagehide")),
    reads: () => ({ ...reads }),
    failCreates: (n: number) => void (failCreates = n),
    failedCreates: () => [...failedCreates],
  };
  Object.defineProperty(window, "__r1", { value: Object.freeze(api), configurable: true });
}

type Ui = Pick<Page, "evaluate"> | Frame;
type H = Record<string, (...a: unknown[]) => unknown>;
export function r1(ui: Ui) {
  const run = <T>(m: string, ...args: unknown[]) =>
    (ui as Page).evaluate((x) => ((window as unknown as { __r1: H }).__r1[x.m] as (...a: unknown[]) => unknown)(...x.args), { m, args }) as Promise<T>;
  return {
    states: () => run<string[]>("states"),
    streams: () => run<number>("streams"),
    gum: () => run<number>("gum"),
    endTrack: () => run<void>("endTrack"),
    recorderError: () => run<void>("recorderError"),
    recorderStops: () => run<void>("recorderStops"),
    hide: () => run<void>("hide"),
    pagehide: () => run<void>("pagehide"),
    reads: () => run<Record<string, number>>("reads"),
    failCreates: (n: number) => run<void>("failCreates", n),
    failedCreates: () => run<string[]>("failedCreates"),
  };
}
