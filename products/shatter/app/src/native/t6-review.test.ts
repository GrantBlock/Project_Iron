// @vitest-environment node
// T6 review round 1 (Hrongar, Farengar's list): local port Host check, inbox move/retry/symlink rules, the command's
// exclusive inbox writes, and the installer's own-shim-only rule. Real fs in temp folders, real HTTP on 127.0.0.1.
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { INBOX_MAX_TRIES, createInboxRouter, isPermanentFailure, type InboxItem } from "./inbox/index";
import { createLocalServer, isLocalHost } from "./local/index";

const appDir = fileURLToPath(new URL("../../", import.meta.url));
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const tmp = () => {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-t6-review-")));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const until = async (ok: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SESSIONS = [{ id: "s-1", name: "Bracket review", slug: "bracket-review" }];

function router(inbox: string, deliver: (i: InboxItem) => unknown, extra: Partial<Parameters<typeof createInboxRouter>[0]> = {}) {
  const r = createInboxRouter({ fs: fs as never, path, inbox, sessions: () => SESSIONS, deliver: deliver as never, debounceMs: 20, rescanMs: 60, ...extra });
  r.start();
  cleanups.push(() => r.stop());
  return r;
}

describe("T6 review: local port Host header (DNS rebinding)", () => {
  it("accepts 127.0.0.1:<port> and localhost:<port> only", async () => {
    expect(isLocalHost("127.0.0.1:3601", 3601)).toBe(true);
    expect(isLocalHost("LOCALHOST:3601", 3601)).toBe(true);
    for (const h of ["evil.example:3601", "127.0.0.1", "127.0.0.1:3600", "", undefined]) expect(isLocalHost(h, 3601), String(h)).toBe(false);
    const srv = createLocalServer({ http, sessions: () => [] });
    const port = await srv.listen(0);
    cleanups.push(() => srv.close());
    const get = (host: string) =>
      new Promise<number>((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, path: "/sessions", headers: { host } }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on("error", reject);
        req.end();
      });
    expect(await get(`127.0.0.1:${port}`)).toBe(200);
    expect(await get(`localhost:${port}`)).toBe(200);
    expect(await get(`rebound.example:${port}`)).toBe(403);
  });
});

describe("T6 review: inbox router", () => {
  it("a delivered file whose move to done/ fails is not delivered again", async () => {
    const inbox = path.join(tmp(), "inbox");
    fs.mkdirSync(inbox, { recursive: true });
    writeFileSync(path.join(inbox, "done"), "a file where done/ should be"); // the move can never succeed
    let calls = 0;
    router(inbox, () => void (calls += 1));
    writeFileSync(path.join(inbox, "bracket-review__a.md"), "# A\n");
    await until(() => calls > 0);
    await wait(500);
    expect(calls).toBe(1);
  });

  it("a file the host refuses for good goes to refused/ after the tries; a transient failure keeps being retried", async () => {
    expect(isPermanentFailure(Object.assign(new Error("x"), { status: 404 }))).toBe(true);
    expect(isPermanentFailure(Object.assign(new Error("x"), { status: 401 }))).toBe(false);
    expect(isPermanentFailure(new Error("fetch failed"))).toBe(false);
    const inbox = path.join(tmp(), "inbox");
    let permanent = 0;
    let transient = 0;
    const failedSeen: string[] = [];
    router(
      inbox,
      (i) => {
        if (i.name === "bad.md") {
          permanent += 1;
          return Promise.reject(Object.assign(new Error("No such session."), { status: 404 }));
        }
        transient += 1;
        return Promise.reject(new Error("host offline"));
      },
      { onFailed: (f) => void failedSeen.push(f.name) },
    );
    fs.mkdirSync(inbox, { recursive: true });
    writeFileSync(path.join(inbox, "bracket-review__bad.md"), "# Bad\n");
    writeFileSync(path.join(inbox, "bracket-review__later.md"), "# Later\n");
    await until(() => failedSeen.length > 0, 8000);
    expect(permanent).toBe(INBOX_MAX_TRIES);
    expect(failedSeen).toEqual(["bad.md"]);
    expect(readdirSync(path.join(inbox, "refused"))).toEqual(["bracket-review__bad.md"]);
    expect(readdirSync(inbox)).toContain("bracket-review__later.md");
    expect(transient).toBeGreaterThan(1);
    // Backed off: far fewer tries than rescans.
    const before = transient;
    await wait(300);
    expect(transient - before).toBeLessThanOrEqual(2);
  });

  it("skips a symbolic link in the inbox (lstat), leaving it in place", async () => {
    const root = tmp();
    const inbox = path.join(root, "inbox");
    fs.mkdirSync(inbox, { recursive: true });
    const outside = path.join(root, "outside.md");
    writeFileSync(outside, "# Outside the inbox\n");
    let calls = 0;
    router(inbox, () => void (calls += 1));
    symlinkSync(outside, path.join(inbox, "bracket-review__link.md"));
    await wait(400);
    expect(calls).toBe(0);
    expect(readdirSync(inbox)).toContain("bracket-review__link.md");
  });
});

describe("T6 review: the shatter command never overwrites an inbox file", () => {
  it("six save-summary at once write six files", async () => {
    const inbox = path.join(tmp(), "inbox");
    const src = tmp();
    writeFileSync(path.join(src, "sum.md"), "# Summary\n");
    const run = () =>
      new Promise<number | null>((resolve) => {
        const c = spawn(process.execPath, [path.join(appDir, "bin", "shatter.mjs"), "save-summary", "--session", "X", "sum.md"], { cwd: src, env: { ...process.env, SHATTER_INBOX: inbox } });
        c.on("close", resolve);
      });
    const codes = await Promise.all(Array.from({ length: 6 }, run));
    expect(codes).toEqual([0, 0, 0, 0, 0, 0]);
    const files = readdirSync(inbox).sort();
    expect(files).toHaveLength(6);
    expect(files.every((f) => /^X__sum(-\d+)?\.md$/.test(f))).toBe(true);
    for (const f of files) expect(readFileSync(path.join(inbox, f), "utf8")).toBe("# Summary\n");
  });
});

describe("T6 review: installer shim", () => {
  it("writes the marker and only overwrites or deletes a shatter.cmd that carries it", () => {
    const nsh = readFileSync(path.join(appDir, "build", "installer.nsh"), "utf8");
    expect(nsh).toMatch(/!define SHATTER_MARK "rem Shatter:/);
    expect(nsh).toContain('FileWrite $R8 "${SHATTER_MARK}$\\r$\\n"');
    const install = nsh.slice(nsh.indexOf("!macro customInstall"), nsh.indexOf("!macroend", nsh.indexOf("!macro customInstall")));
    const uninstall = nsh.slice(nsh.indexOf("!macro customUnInstall"));
    for (const block of [install, uninstall]) expect(block).toMatch(/shatterShimIsOurs[\s\S]*StrCmp \$R9 "1" 0 /);
    expect(uninstall.indexOf("shatterShimIsOurs")).toBeLessThan(uninstall.indexOf("Delete"));
  });
});
