// @vitest-environment node
// T6 (Lydia, written before the code): packages/scope, the Local part (SPEC "Local and Shared", ticket T6 item 4).
//
// Contract for Hrongar (Coder):
//   - Where: /packages/scope/index.ts (repo root; "no deps", plain TypeScript). This test imports "./index".
//   - HOW FRAG USES IT (A, your choice): a relative import from the app, e.g. "../../../../packages/scope", or a tsconfig/Vite
//     alias. Whatever you choose, `pnpm test`, `pnpm lint`, `pnpm build` (tsc --noEmit + vite build + build:electron) must pass:
//     add "../../../packages/scope" to tsconfig.json "include" and to vite's server.fs.allow if needed. I already changed
//     app/vitest.config.ts so Frag's vitest runs this file (include "../../../packages/scope/**/*.test.ts" and
//     server.fs.allow "../../.."): that is where these unit tests run (A).
//   - Exports:
//       type Scope = "local" | "shared";
//       type Scoped<T> = T & { scope: Scope };
//       share<T extends { id: string }>(item: T, options: { includeShots: boolean }): Scoped<T>   // scope "shared", NEW object
//       makeLocal<T extends { id: string }>(item: T): Scoped<T>                                    // scope "local", NEW object
//       pendingShared(): readonly Scoped<{ id: string }>[]    // the queue of shared changes not yet sent to a host (T7 sends them)
//       drainPending(): Scoped<{ id: string }>[]             // returns the queue and empties it (T7, after a send; also test cleanup)
//   - share(): never mutates its argument. Without includeShots ("Text only", the default question answer) it DROPS the shot
//     references: `shots` becomes [] when the item has a `shots` array, and every entry of `messages` loses `imagePath` and
//     `image` (their text, role, seen, assumed, imageName stay). With includeShots: true they stay as they are.
//     Everything else of the item is kept as it is.
//   - share() puts the shared item in the queue (one entry per id, the latest wins, in the order first queued); there is no host
//     in Run 1, T7 adds one. makeLocal() takes that id out of the queue again (the share was not sent yet).
import { afterEach, describe, expect, it } from "vitest";
import { drainPending, makeLocal, pendingShared, share, type Scoped } from "./index";

afterEach(() => void drainPending());

const thread = () => ({
  id: "session-1",
  title: "Session 1",
  scope: "local" as const,
  shots: [{ id: "s1", name: "Shot 1 · 10:00:00 AM", path: "/ud/Local/captures/snap-1.png" }],
  messages: [
    { id: "m1", role: "grant", text: "What is open?", imagePath: "/ud/Local/captures/snap-1.png", image: "data:image/png;base64,AA", imageName: "Shot 1 · 10:00:00 AM" },
    { id: "m2", role: "frag", text: "A window.", seen: ["a window"], assumed: ["it is Frag"] },
  ],
});

describe("scope", () => {
  it("share makes a new shared object and leaves the original alone", () => {
    const t = thread();
    const s = share(t, { includeShots: true });
    expect(s).not.toBe(t);
    expect(s.scope).toBe("shared");
    expect(t.scope).toBe("local");
    expect(t.shots).toHaveLength(1);
  });

  it("Text only drops the shot references (shots and each message's imagePath and image), keeps the text", () => {
    const s = share(thread(), { includeShots: false });
    expect(s.shots).toEqual([]);
    expect(s.messages[0]).toEqual({ id: "m1", role: "grant", text: "What is open?", imageName: "Shot 1 · 10:00:00 AM" });
    expect(s.messages[1]).toEqual({ id: "m2", role: "frag", text: "A window.", seen: ["a window"], assumed: ["it is Frag"] });
    expect(s.id).toBe("session-1");
    expect(s.title).toBe("Session 1");
  });

  it("Include shots keeps them", () => {
    const t = thread();
    expect(share(t, { includeShots: true })).toEqual({ ...t, scope: "shared" });
  });

  it("an item without shots or messages is shared without gaining any", () => {
    const s = share({ id: "x", name: "pack" }, { includeShots: false });
    expect(s).toEqual({ id: "x", name: "pack", scope: "shared" });
    expect("shots" in s).toBe(false);
  });

  it("makeLocal returns a new local object with everything else as it was", () => {
    const shared = share(thread(), { includeShots: true });
    const l = makeLocal(shared);
    expect(l).not.toBe(shared);
    expect(l).toEqual({ ...shared, scope: "local" });
    expect(shared.scope).toBe("shared");
    const typed: Scoped<{ id: string }> = l;
    expect(typed.scope).toBe("local");
  });

  it("the queue: share adds the shared item, one entry per id (latest wins, first position kept), makeLocal takes it out", () => {
    expect(pendingShared()).toEqual([]);
    share({ id: "a", text: "1" }, { includeShots: false });
    share({ id: "b", text: "1" }, { includeShots: false });
    share({ id: "a", text: "2" }, { includeShots: false });
    expect(pendingShared().map((x) => [x.id, (x as { text?: string }).text, x.scope])).toEqual([
      ["a", "2", "shared"],
      ["b", "1", "shared"],
    ]);
    makeLocal({ id: "a", text: "2" });
    expect(pendingShared().map((x) => x.id)).toEqual(["b"]);
  });

  it("pendingShared gives a copy: changing it does not change the queue; drainPending returns the queue and empties it", () => {
    share({ id: "a" }, { includeShots: false });
    (pendingShared() as unknown[]).length = 0;
    expect(pendingShared()).toHaveLength(1);
    expect(drainPending().map((x) => x.id)).toEqual(["a"]);
    expect(pendingShared()).toEqual([]);
    expect(drainPending()).toEqual([]);
  });
});
