import { describe, expect, it, vi } from "vitest";
import { parseRoute, routePath } from "../shell/route";
import { DISTILL_SRC, probeDistill } from "./DistillScreen";

describe("H13 Distill route", () => {
  it("/hoard/distill is the Distill screen on Home and round-trips", () => {
    const r = parseRoute("/hoard/distill");
    expect(r).toEqual({ tab: "home", settings: false, distill: true });
    expect(routePath(r)).toBe("/hoard/distill");
    expect(parseRoute("/hoard/distill/")).toEqual({ tab: "home", settings: false, distill: true });
  });
});

describe("H13 probeDistill", () => {
  const answer = (status: number) => vi.fn(async () => new Response(null, { status }));
  it("HEADs the build path on the same origin, with no token or Authorization", async () => {
    const f = answer(200);
    expect(await probeDistill(f as unknown as typeof fetch)).toBe("installed");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DISTILL_SRC);
    expect(init.method).toBe("HEAD");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toBeUndefined();
  });
  it("404 is not installed; 5xx and network errors are failed", async () => {
    expect(await probeDistill(answer(404) as unknown as typeof fetch)).toBe("not-installed");
    expect(await probeDistill(answer(502) as unknown as typeof fetch)).toBe("failed");
    expect(await probeDistill((async () => Promise.reject(new TypeError("net"))) as unknown as typeof fetch)).toBe("failed");
  });
});
