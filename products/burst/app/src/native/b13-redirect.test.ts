// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it, vi } from "vitest";
import { navigationGuards, REPO_URL } from "./links";

// B13 acceptance (Lydia, written before the code): will-redirect is guarded like will-navigate. Contract: e2e/CONTRACT-B13.md.
// Assumed export (src/native/links.ts): navigationGuards(shell, isAppUrl) -> { willNavigate(event, url), willRedirect(event, url) }
// where isAppUrl(url) is the main process's own-origin check, event has preventDefault(), and shell has openExternal(url).
const isAppUrl = (u: string) => u.startsWith("burst://app/");
const URLS = [
  "burst://app/",
  "burst://app/index.html?week=2026-12-14",
  "burst://evil/",
  "https://example.com/",
  "http://localhost:1420/",
  "javascript:alert(1)",
  "file:///etc/passwd",
  `${REPO_URL}/issues/2`,
  "https://github.com.evil.com/grantblock/project_iron/issues/1",
  "not a url",
  "",
];

function run(kind: "willNavigate" | "willRedirect", url: string) {
  const shell = { openExternal: vi.fn(async () => undefined) };
  const g = navigationGuards(shell, isAppUrl);
  const event = { preventDefault: vi.fn() };
  g[kind](event, url);
  return { prevented: event.preventDefault.mock.calls.length > 0, shell };
}

describe("will-redirect guard", () => {
  it("denies off-app URLs and lets own-app URLs through", () => {
    expect(run("willRedirect", "burst://app/index.html").prevented).toBe(false);
    for (const u of URLS.filter((x) => !isAppUrl(x))) expect(run("willRedirect", u).prevented, u).toBe(true);
  });
  it("allows exactly what will-navigate allows", () => {
    for (const u of URLS) expect(run("willRedirect", u).prevented, u).toBe(run("willNavigate", u).prevented);
  });
  it("never opens an arbitrary or non-repository URL in the system browser", () => {
    for (const u of ["https://example.com/", "javascript:alert(1)", "https://github.com.evil.com/grantblock/project_iron/issues/1", "file:///etc/passwd"]) {
      expect(run("willRedirect", u).shell.openExternal, u).not.toHaveBeenCalled();
    }
  });
  it("will-navigate still opens a repository link externally and blocks it in-app", () => {
    const r = run("willNavigate", `${REPO_URL}/issues/2`);
    expect(r.prevented).toBe(true);
    expect(r.shell.openExternal).toHaveBeenCalledWith(`${REPO_URL}/issues/2`);
  });
});
