// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hits, makeClient, manualClock, startFake, type Fake } from "./helpers";
import { nodeStatus } from "../../netting-api/test/fixtures";

// H2: SSE with Last-Event-ID. client.events.subscribe(onEvent, { onState }) returns an unsubscribe function.
// onState: "connecting" | "open" | "retrying" | "closed". Reconnects wait backoffDelay(attempt) on the clock.
let fake: Fake;
beforeAll(async () => {
  fake = await startFake();
});
afterAll(() => fake.close());
beforeEach(() => fake.ctl.reset());

type Ev = { id: string; type: string; data: unknown };
function collect(client: ReturnType<typeof makeClient>["client"]) {
  const events: Ev[] = [];
  const states: string[] = [];
  const unsub = client.events.subscribe((e: Ev) => events.push(e), { onState: (s: string) => states.push(s) });
  const until = (pred: () => boolean) => vi.waitFor(() => expect(pred()).toBe(true), { timeout: 5000, interval: 5 });
  return { events, states, unsub, until, ids: () => events.map((e) => e.id) };
}
const eventRequests = async () => hits(await fake.ctl.log(), "GET", /\/api\/v1\/events/);

describe("H2 SSE", () => {
  it("delivers events with id, type and parsed data; sends Accept and Authorization, no Last-Event-ID on first connect", async () => {
    const { client } = makeClient(fake);
    const c = collect(client);
    await c.until(() => c.states.includes("open"));
    const id = await fake.ctl.emit("node.status", nodeStatus);
    await c.until(() => c.events.length === 1);
    expect(c.events[0]).toMatchObject({ id, type: "node.status", data: nodeStatus });
    const [req] = await eventRequests();
    expect(req.headers["accept"]).toContain("text/event-stream");
    expect(req.headers["authorization"]).toMatch(/^Bearer /);
    expect(req.headers["last-event-id"]).toBeUndefined();
    c.unsub();
  });

  it("resumes with Last-Event-ID after a dropped stream: no gaps, no duplicates", async () => {
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    const c = collect(client);
    await c.until(() => c.states.includes("open"));
    for (let i = 0; i < 3; i++) await fake.ctl.emit("node.status", { ...nodeStatus, name: `[pc-${i}]` });
    await c.until(() => c.events.length === 3);
    const lastSeen = c.ids()[2];

    await fake.ctl.dropEvents();
    await c.until(() => c.states.includes("retrying"));
    // These two happen while the phone is waiting to reconnect: they must come from the replay.
    await fake.ctl.emit("node.status", { ...nodeStatus, name: "[pc-3]" });
    await fake.ctl.emit("node.status", { ...nodeStatus, name: "[pc-4]" });
    await clock.release();
    await c.until(() => c.events.length >= 5);
    await new Promise((r) => setTimeout(r, 50)); // let a duplicate show up if there is one

    const ids = c.ids();
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(ids.map(Number)).toEqual([...ids.map(Number)].sort((a, b) => a - b)); // ascending
    expect(Number(ids[4]) - Number(ids[0])).toBe(4); // consecutive: no gap
    expect(c.events.map((e) => (e.data as { name: string }).name)).toEqual(["[pc-0]", "[pc-1]", "[pc-2]", "[pc-3]", "[pc-4]"]);

    const reqs = await eventRequests();
    expect(reqs).toHaveLength(2);
    expect(reqs[1].headers["last-event-id"]).toBe(lastSeen);
    expect(clock.slept).toEqual([1000]);
    c.unsub();
  });

  it("drops events a server repeats on resume (at-least-once replay): still exactly once each", async () => {
    await fake.ctl.eventConfig({ overlap: 2 }); // on resume the fake restarts 2 events before Last-Event-ID
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    const c = collect(client);
    await c.until(() => c.states.includes("open"));
    for (let i = 0; i < 4; i++) await fake.ctl.emit("node.status", nodeStatus);
    await c.until(() => c.events.length === 4);
    await fake.ctl.dropEvents();
    await c.until(() => c.states.includes("retrying"));
    await fake.ctl.emit("node.status", nodeStatus);
    await clock.release();
    await c.until(() => c.events.length >= 5);
    await new Promise((r) => setTimeout(r, 50));
    expect(c.ids()).toHaveLength(5);
    expect(new Set(c.ids()).size).toBe(5);
    c.unsub();
  });

  it("reconnect follows the same backoff: 1 s, 2 s, 4 s while the server fails, and resets after a successful open", async () => {
    const clock = manualClock();
    await fake.ctl.fail("GET /api/v1/events", 503, 3);
    const { client } = makeClient(fake, { clock });
    const c = collect(client);
    await clock.release();
    await clock.release();
    await clock.release();
    await c.until(() => c.states.includes("open"));
    expect(clock.slept).toEqual([1000, 2000, 4000]);

    await fake.ctl.dropEvents();
    await c.until(() => c.states.filter((s) => s === "retrying").length >= 4);
    await clock.release();
    await c.until(() => c.states.filter((s) => s === "open").length >= 2);
    expect(clock.slept).toEqual([1000, 2000, 4000, 1000]); // the counter went back to 0 after the successful open
    c.unsub();
  });

  it("a 401 on the stream is not retried: 1 request, state closed, revoked fires", async () => {
    await fake.ctl.fail("GET /api/v1/events", 401, 100);
    const clock = manualClock();
    const { client } = makeClient(fake, { clock });
    const c = collect(client);
    await c.until(() => c.states.includes("closed"));
    await new Promise((r) => setTimeout(r, 50));
    expect(await eventRequests()).toHaveLength(1);
    expect(clock.slept).toEqual([]);
    expect(client.revoked.value).toBe(true);
    expect((await fake.ctl.auth()).failures).toBe(1);
  });

  it("a 403 on the stream is not retried either, and does not fire revoked", async () => {
    await fake.ctl.fail("GET /api/v1/events", 403, 100);
    const { client, clock } = makeClient(fake);
    const c = collect(client);
    await c.until(() => c.states.includes("closed"));
    await new Promise((r) => setTimeout(r, 50));
    expect(await eventRequests()).toHaveLength(1);
    expect(clock.slept).toEqual([]);
    expect(client.revoked.value).toBe(false);
  });

  it("unsubscribe closes the stream and stops reconnecting", async () => {
    const { client } = makeClient(fake);
    const c = collect(client);
    await c.until(() => c.states.includes("open"));
    c.unsub();
    await fake.ctl.dropEvents();
    await fake.ctl.emit("node.status", nodeStatus);
    await new Promise((r) => setTimeout(r, 100));
    expect(await eventRequests()).toHaveLength(1);
    expect(c.events).toHaveLength(0);
  });
});
