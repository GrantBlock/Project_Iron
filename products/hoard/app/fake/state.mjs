// In-memory state of the fake Netting server. Invented fixtures only: no real hosts, devices, addresses or keys
// (placeholders like [netting-host], [pc-1], [phone-1]; ISSUES 3). Later tasks add their own slices here and in
// `freshState()`, and tests reset or patch them through /__fake/.

export const FAKE_VERSION = "0.0.0-fake";

export function freshState() {
  return {
    startedAt: Date.now(),
    health: {
      version: FAKE_VERSION,
      diskFreeBytes: 412_316_860_416,
      relay: { enabled: true, region: "[relay-1]" },
      path: "direct",
    },
  };
}

/** Shallow-per-slice merge: `{ health: { path: "relayed" } }` changes only that field of that slice. */
export function patchState(state, patch) {
  for (const [key, value] of Object.entries(patch ?? {})) {
    const cur = state[key];
    state[key] =
      cur && typeof cur === "object" && !Array.isArray(cur) && value && typeof value === "object" && !Array.isArray(value)
        ? { ...cur, ...value }
        : value;
  }
  return state;
}
