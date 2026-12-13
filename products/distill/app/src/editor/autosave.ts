// SPDX-License-Identifier: AGPL-3.0-only
// Autosave (T5): a trailing debounce on setTimeout over one note's text. One save at a time; a change made while a save
// runs is saved after it, after the delay. A failed save leaves the text dirty; the next change tries again.

/** (A) 400 ms: a burst of keys is one write, and the write plus the disk fit well inside the 1 s budget. */
export const AUTOSAVE_DELAY_MS = 400;

export interface Autosave {
  change(text: string): void;
  readonly dirty: boolean;
  flush(): Promise<void>;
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
  const notify = () => opts.onState?.();
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const arm = () => {
    clear();
    if (!disposed) timer = setTimeout(() => void run(), delay);
  };

  async function run(): Promise<void> {
    timer = undefined;
    if (disposed || inFlight || text === saved) return;
    const t = text;
    let ok = false;
    inFlight = (async () => {
      try {
        await opts.save(t);
        saved = t;
        ok = true;
      } catch {
        /* stays dirty; the UI shows the error and the next change tries again */
      }
    })();
    await inFlight;
    inFlight = null;
    if (ok && !disposed && text !== saved && timer === undefined) arm();
    notify();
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
      if (text !== saved) await run();
    },
    markSaved(t) {
      saved = t;
      if (text === saved) clear();
      notify();
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}
