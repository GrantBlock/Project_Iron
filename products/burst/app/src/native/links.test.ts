// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it, vi } from "vitest";
import { branchUrl, externalLinks, isRepoGithubUrl, isSafeBranch, REPO_URL } from "./links";

describe("isRepoGithubUrl", () => {
  it("accepts this repository's issues, pull requests and branch trees", () => {
    expect(isRepoGithubUrl(`${REPO_URL}/issues/2`)).toBe(true);
    expect(isRepoGithubUrl(`${REPO_URL}/pull/15`)).toBe(true);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/burst/B07-detail`)).toBe(true);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/v1.2_x`)).toBe(true);
  });
  it("rejects .. and . segments, raw or encoded", () => {
    expect(isRepoGithubUrl(`${REPO_URL}/../other/issues/1`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/issues/../../other/repo/issues/1`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/../..`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/a/./b`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/%2e%2e/x`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/a//b`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/`)).toBe(false);
  });
  it("rejects other schemes", () => {
    expect(isRepoGithubUrl("javascript:alert(1)")).toBe(false);
    expect(isRepoGithubUrl("javascript://github.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("http://github.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("file:///etc/passwd")).toBe(false);
    expect(isRepoGithubUrl("burst://app/")).toBe(false);
  });
  it("rejects look-alike hosts, ports and userinfo", () => {
    expect(isRepoGithubUrl("https://github.com.evil.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}.evil.com/pull/1`)).toBe(false);
    expect(isRepoGithubUrl("https://www.github.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://gist.github.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://githu b.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://github.com:8443/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://evil@github.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://u:p@github.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://github.com@evil.com/grantblock/project_iron/issues/1")).toBe(false);
  });
  it("rejects other repositories, other paths, query, fragment and non-normalized text", () => {
    expect(isRepoGithubUrl("https://github.com/other/repo/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://github.com/grantblock/project_iron2/issues/1")).toBe(false);
    expect(isRepoGithubUrl(REPO_URL)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/issues/1a`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/issues/`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/settings`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/issues/1?x=1`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/issues/1#c`)).toBe(false);
    expect(isRepoGithubUrl("https://GitHub.com/grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl("https://github.com\\grantblock/project_iron/issues/1")).toBe(false);
    expect(isRepoGithubUrl(` ${REPO_URL}/issues/1`)).toBe(false);
    expect(isRepoGithubUrl(`${REPO_URL}/tree/a b`)).toBe(false);
    expect(isRepoGithubUrl(undefined)).toBe(false);
    expect(isRepoGithubUrl("not a url")).toBe(false);
  });
});

describe("branches", () => {
  it("isSafeBranch: only [A-Za-z0-9._/-], no empty, . or .. segments", () => {
    expect(isSafeBranch("burst/B07-detail")).toBe(true);
    for (const b of ["", "..", "../..", "a/../b", ".", "a/./b", "/a", "a/", "a//b", "a b", "a%2e", "a?b", "a#b", "ä", "a\\b"]) expect(isSafeBranch(b)).toBe(false);
  });
  it("branchUrl gives the tree URL or null", () => {
    expect(branchUrl("tests/B02-contract")).toBe(`${REPO_URL}/tree/tests/B02-contract`);
    expect(branchUrl("../..")).toBeNull();
    expect(branchUrl("burst/B07 x")).toBeNull();
  });
});

describe("externalLinks (Electron guard, shell passed in)", () => {
  it("opens only valid repository links externally and always denies the window", () => {
    const shell = { openExternal: vi.fn(() => Promise.resolve()) };
    const g = externalLinks(shell);
    expect(g.openWindow({ url: `${REPO_URL}/pull/5` })).toEqual({ action: "deny" });
    expect(shell.openExternal).toHaveBeenCalledTimes(1);
    expect(shell.openExternal).toHaveBeenCalledWith(`${REPO_URL}/pull/5`);
    for (const url of ["javascript:alert(1)", "http://github.com/grantblock/project_iron/issues/1", `${REPO_URL}/../x/issues/1`, "https://github.com.evil.com/grantblock/project_iron/issues/1", "https://a@github.com/grantblock/project_iron/issues/1", "https://example.com/"]) {
      expect(g.openWindow({ url })).toEqual({ action: "deny" });
      expect(g.open(url)).toBe(false);
    }
    expect(shell.openExternal).toHaveBeenCalledTimes(1);
    expect(g.open(`${REPO_URL}/tree/burst/B07-detail`)).toBe(true);
    expect(shell.openExternal).toHaveBeenCalledTimes(2);
  });
  it("a rejected openExternal does not throw", async () => {
    const g = externalLinks({ openExternal: () => Promise.reject(new Error("no browser")) });
    expect(g.openWindow({ url: `${REPO_URL}/issues/1` })).toEqual({ action: "deny" });
    await Promise.resolve();
  });
});
