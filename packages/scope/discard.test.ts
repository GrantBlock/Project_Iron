// @vitest-environment node
// T6 review round 1 (Hrongar): discard(id) takes an item out of the host queue (a closed session).
import { afterEach, describe, expect, it } from "vitest";
import { discard, drainPending, pendingShared, share } from "./index";

afterEach(() => void drainPending());

describe("discard", () => {
  it("removes only that id from the queue and leaves the item alone", () => {
    const a = { id: "a", shots: [1] };
    share(a, { includeShots: false });
    share({ id: "b" }, { includeShots: false });
    discard("a");
    discard("missing");
    expect(pendingShared().map((x) => x.id)).toEqual(["b"]);
    expect(a.shots).toEqual([1]);
  });
});
