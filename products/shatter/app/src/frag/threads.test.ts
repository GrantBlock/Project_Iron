// S16 (Lydia, written before the code): which Frag thread a view belongs to and what the view is called.
// Contract: products/shatter/tickets/S16-CONTRACT.md (section 1). New file src/frag/threads.ts; viewLabel stays in src/frag/host.ts.
import { describe, expect, it } from "vitest";
import { appKey } from "../shell/frames";
import { demoAppName, threadKeyOf } from "./threads";
import { viewLabel, type ShatterView } from "./host";

const HOARD = "http://localhost:4401/hoard/";
const FRAG = "http://localhost:4402/";

describe("threadKeyOf: the thread of a view", () => {
  it("a web view is its S14 app key: every page of Hoard is one thread, whatever the session", () => {
    expect(threadKeyOf({ kind: "web", url: HOARD }, "s1")).toBe(appKey(HOARD));
    expect(threadKeyOf({ kind: "web", url: HOARD }, "s1")).toBe("http://localhost:4401/hoard");
    for (const url of ["http://localhost:4401/hoard", "http://localhost:4401/hoard/", "http://localhost:4401/hoard/items/7?q=1#top", "HTTP://LOCALHOST:4401/hoard/x"]) {
      expect(threadKeyOf({ kind: "web", url }, "s1")).toBe("http://localhost:4401/hoard");
    }
    expect(threadKeyOf({ kind: "web", url: HOARD }, "s1")).toBe(threadKeyOf({ kind: "web", url: HOARD }, "s2"));
  });

  it("Hoard and Frag demo tabs are two threads (different port, different first path segment)", () => {
    expect(threadKeyOf({ kind: "web", url: FRAG }, "s1")).toBe("http://localhost:4402");
    expect(threadKeyOf({ kind: "web", url: FRAG }, "s1")).not.toBe(threadKeyOf({ kind: "web", url: HOARD }, "s1"));
    expect(threadKeyOf({ kind: "web", url: "http://localhost:4401/collide/" }, "s1")).not.toBe(threadKeyOf({ kind: "web", url: HOARD }, "s1"));
  });

  it("a VNC view keeps today's key (the session id), and so does a session with no view", () => {
    expect(threadKeyOf({ kind: "vnc", url: "pc-2:5900" }, "s1")).toBe("s1");
    expect(threadKeyOf({ kind: "vnc", url: "pc-3:5900" }, "s1")).toBe("s1");
    expect(threadKeyOf(null, "s7")).toBe("s7");
  });

  it("a web view whose url is not an http(s) URL (appKey null) falls back to the session id (A)", () => {
    expect(threadKeyOf({ kind: "web", url: "not a url" }, "s1")).toBe("s1");
  });
});

describe("demoAppName: the Builds row a web view belongs to", () => {
  const rows = [
    { name: "hoard", port: 4401 },
    { name: "frag", port: 4402 },
  ];
  it("a localhost web view whose port is a Builds row gives that row's name", () => {
    expect(demoAppName(HOARD, rows)).toBe("hoard");
    expect(demoAppName("http://localhost:4402/", rows)).toBe("frag");
    expect(demoAppName("http://localhost:4401/hoard/items/7?x=1", rows)).toBe("hoard");
  });
  it("no match, no rows, no explicit port, another host or a bad url give null", () => {
    expect(demoAppName("http://localhost:4999/", rows)).toBeNull();
    expect(demoAppName(HOARD, [])).toBeNull();
    expect(demoAppName("http://localhost/", rows)).toBeNull();
    expect(demoAppName("http://pc-2:4401/hoard/", rows)).toBeNull();
    expect(demoAppName("http://127.0.0.1:4401/hoard/", rows)).toBeNull();
    expect(demoAppName("nonsense", rows)).toBeNull();
  });
});

describe("viewLabel: Shatter · <app name>, else Shatter · localhost:<port>", () => {
  const web: ShatterView = { kind: "web", rect: null, node: "localhost", port: 4401, session: "Project Iron demos", stale: false };
  it("a view with app set is Shatter · <app>", () => {
    expect(viewLabel({ ...web, app: "hoard" })).toBe("Shatter · hoard");
    expect(viewLabel({ ...web, port: 4402, app: "frag" })).toBe("Shatter · frag");
  });
  it("a localhost web view without a Builds row is Shatter · localhost:<port>", () => {
    expect(viewLabel(web)).toBe("Shatter · localhost:4401");
  });
  it("everything else is as before: node:port, or the session name when there is none", () => {
    expect(viewLabel({ ...web, node: "127.0.0.1", port: 4401 })).toBe("Shatter · 127.0.0.1:4401");
    expect(viewLabel({ kind: "vnc", rect: null, node: "pc-2", port: 5900, session: "Line 3", stale: false })).toBe("Shatter · pc-2:5900");
    expect(viewLabel({ kind: "web", rect: null, session: "Line 3", stale: false })).toBe("Shatter · Line 3");
  });
});
