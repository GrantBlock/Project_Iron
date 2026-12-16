// S2 (Lydia, Planner answer 6): `collide:` thread keys (a Collide tab's thread, `collide:<file name>`) are kept like app keys:
// a session delete (keepOnly) never drops them. Contract: products/shatter/tickets/S2-CONTRACT.md section 2.
import { describe, expect, it } from "vitest";
import { createFragKeeper } from "./FragAdapter";

describe("createFragKeeper with a collide: thread key", () => {
  it("keepOnly(ids) keeps a collide:<file> thread (like an http app thread) and still drops a deleted session's", () => {
    const keeper = createFragKeeper();
    keeper.get("s1");
    keeper.get("s2");
    keeper.get("collide:board.collide");
    keeper.get("http://localhost:4401/hoard");
    keeper.keepOnly(["s1"]);
    expect(keeper.all().map((k) => k.key)).toEqual(["s1", "collide:board.collide", "http://localhost:4401/hoard"]);
    keeper.keepOnly([]);
    expect(keeper.all().map((k) => k.key)).toEqual(["collide:board.collide", "http://localhost:4401/hoard"]);
    keeper.dispose();
  });
});
