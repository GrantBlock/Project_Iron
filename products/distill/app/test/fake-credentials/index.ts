// SPDX-License-Identifier: AGPL-3.0-only
// The fake OS credential store (T14, Lydia): test support, green from the start. It stands in for the real one behind `platform`
// (test/T14-CONTRACT.md "The credential bridge"); no real keychain, no real Claude call. Node side; the browser fake has its own copy in
// test/t14-fake-bridge.ts (that body must be self-contained).
export interface FakeCredentials {
  get(account: string): Promise<string | null>;
  set(account: string, secret: string): Promise<void>;
  delete(account: string): Promise<void>;
  /** Everything stored, account -> secret (a copy). */
  dump(): Record<string, string>;
  /** Every call, oldest first. `secret` is only ever on a `set`. */
  calls: { op: "get" | "set" | "delete"; account: string; secret?: string }[];
  /** The next call of this kind rejects with `message` (once). */
  failNext(op: "get" | "set" | "delete", message?: string): void;
}

export function createFakeCredentials(initial: Record<string, string> = {}): FakeCredentials {
  const store = new Map<string, string>(Object.entries(initial));
  const failing = new Map<string, string>();
  const calls: FakeCredentials["calls"] = [];
  const gate = (op: "get" | "set" | "delete") => {
    const msg = failing.get(op);
    if (msg !== undefined) {
      failing.delete(op);
      throw new Error(msg);
    }
  };
  return {
    calls,
    async get(account) {
      calls.push({ op: "get", account });
      gate("get");
      return store.get(account) ?? null;
    },
    async set(account, secret) {
      calls.push({ op: "set", account, secret });
      gate("set");
      store.set(account, secret);
    },
    async delete(account) {
      calls.push({ op: "delete", account });
      gate("delete");
      store.delete(account);
    },
    dump: () => Object.fromEntries(store),
    failNext(op, message = "credential store unavailable") {
      failing.set(op, message);
    },
  };
}
