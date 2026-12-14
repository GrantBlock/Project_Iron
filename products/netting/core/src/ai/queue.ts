// SPDX-License-Identifier: AGPL-3.0-only
// Per-key FIFO limiter: at most `limit` in flight per key; later callers wait (SPEC 2.6, queue 2 per user).
export class KeyedLimiter {
  private active = new Map<string, number>();
  private waiting = new Map<string, Array<() => void>>();
  constructor(private limit: number) {}

  async acquire(key: string): Promise<() => void> {
    const n = this.active.get(key) ?? 0;
    if (n < this.limit) this.active.set(key, n + 1);
    else await new Promise<void>((res) => { const q = this.waiting.get(key) ?? []; q.push(res); this.waiting.set(key, q); });
    let done = false;
    return () => { if (done) return; done = true; this.release(key); };
  }

  private release(key: string) {
    const q = this.waiting.get(key);
    const next = q?.shift();
    if (q && q.length === 0) this.waiting.delete(key);
    if (next) { next(); return; } // slot passes straight to the next waiter
    const n = (this.active.get(key) ?? 1) - 1;
    if (n <= 0) this.active.delete(key); else this.active.set(key, n);
  }
}
