// SPDX-License-Identifier: AGPL-3.0-only
// Autosave (T5): a trailing debounce on setTimeout over one note's text. One save at a time; a change made while a save
// runs is saved after it, after the delay. A failed save leaves the text dirty; the next change tries again. A save
// started by the timer never throws out of it; `flush()` rejects with the save's error, so a tab close or a quit can see
// that the text did not land (review r1 must-fix 2), and `error` holds the last failure until a save works.

/** (A) 400 ms: a burst of keys is one write, and the write plus the disk fit well inside the 1 s budget. */
export const AUTOSAVE_DELAY_MS = 400;

export interface Autosave {
  change(text: string): void;
  readonly dirty: boolean;
  /** Rejects with the save's error when the text could not be saved (it stays dirty). */
  flush(): Promise<void>;
  /** The last save's error, null once a save has worked (or markSaved). */
  readonly error: unknown;
  markSaved(text: string): void;
  dispose(): void;
}

export function createAutosave(opts: {
  initial: string;
  save(text: string): Promise<void>;
  delayMs?: number;
  /** Called whenever `dirty` may have changed (after a change, a save, markSaved). */
  onState?: () => void;
}): Autosave {
  const delay = opts.delayMs ?? AUTOSAVE_DELAY_MS;
  let saved = opts.initial;
  let text = opts.initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | null = null;
  let disposed = false;
  let error: unknown = null;
  const notify = () => opts.onState?.();
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const arm = () => {
    clear();
    if (!disposed) timer = setTimeout(() => void run(), delay);
  };

  /** Saves the text now; resolves with the save's error (undefined when it worked or there was nothing to save). */
  async function run(): Promise<unknown> {
    clear();
    if (disposed || inFlight || text === saved) return undefined;
    const t = text;
    let failed: unknown;
    let ok = false;
    inFlight = (async () => {
      try {
        await opts.save(t);
        saved = t;
        ok = true;
        error = null;
      } catch (e) {
        // Stays dirty; the UI shows the error and the next change (or a flush) tries again.
        failed = e ?? new Error("save failed");
        error = failed;
      }
    })();
    await inFlight;
    inFlight = null;
    if (ok && !disposed && text !== saved && timer === undefined) arm();
    notify();
    return failed;
  }

  return {
    change(next) {
      if (disposed) return;
      text = next;
      if (text === saved) clear();
      else if (!inFlight) arm();
      else clear(); // re-armed when the running save finishes
      notify();
    },
    get dirty() {
      return text !== saved;
    },
    async flush() {
      clear();
      while (inFlight) await inFlight;
      if (text === saved || disposed) return;
      const failed = await run();
      if (failed !== undefined) throw failed;
      // Another flush may have started the save this one waited for; whatever is still unsaved is saved now.
      while (inFlight) await inFlight;
      if (text !== saved && !disposed) {
        const again = await run();
        if (again !== undefined) throw again;
      }
    },
    get error() {
      return error;
    },
    markSaved(t) {
      saved = t;
      error = null;
      if (text === saved) clear();
      notify();
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}
