// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as nodeFs from "node:fs";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLibraries } from "../src/native/libraries";
import { appDir } from "./t2-helpers";
import { cleanTmps, enc, makeHarness, tmpDir } from "./t3-helpers";

// T3 acceptance (Lydia): no device token, real host name or IP in any fixture or settings file.
afterEach(cleanTmps);

const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const ALLOWED_HOST = /^(127\.0\.0\.1|localhost|\[netting-host\]|\[pc-\d\])$/;
/** Findings: private/tailnet IPv4 (anything but 127.0.0.1), *.ts.net, *.local, *.lan, *.internal names, Bearer tokens, long key-like strings. */
function findings(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g)) if (m[0] !== "127.0.0.1" && !/^\d+\.\d+\.\d+$/.test(m[0])) out.push(`ip ${m[0]}`);
  for (const m of text.matchAll(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(ts\.net|local|lan|internal|home\.arpa)\b/gi)) if (!ALLOWED_HOST.test(m[0])) out.push(`host ${m[0]}`);
  for (const m of text.matchAll(/Bearer\s+[A-Za-z0-9._~+/-]{12,}/g)) out.push(`token ${m[0]}`);
  for (const m of text.matchAll(/\b(sk|tskey|ghp|xox[bp])-[A-Za-z0-9-]{10,}/g)) out.push(`key ${m[0]}`);
  return out;
}

describe("no secrets or real hosts", () => {
  it("the T2/T3 fixtures hold none", () => {
    const files = walk(join(appDir, "test", "fixtures")).filter((p) => !/\.(png|ico|m4a)$/.test(p));
    expect(files.length).toBeGreaterThan(0);
    const bad = files.flatMap((f) => findings(readFileSync(f, "utf8")).map((x) => `${f}: ${x}`));
    expect(bad).toEqual([]);
  });

  it("libraries.json and .distill/library.json hold no token, host or IP, even with a Shared library and a token in the credential store", async () => {
    const settingsDir = tmpDir();
    const h = await makeHarness("shared"); // the fake token exists only in the credential store and the server
    const api = createLibraries({ fs: nodeFs, settingsDir });
    const root = tmpDir();
    await api.add({ name: "Home", root, scope: "local" });
    await api.add({ name: "Plant", root: "Shared/Plant", scope: "shared" });
    await h.store.create("A.md", enc("a"));
    const all = [...walk(settingsDir), ...walk(root)].map((p) => readFileSync(p, "utf8"));
    for (const text of all) {
      expect(text).not.toContain(h.fake!.token);
      expect(findings(text)).toEqual([]);
    }
    // the settings file has no host or token field at all
    const parsed = JSON.stringify(JSON.parse(readFileSync(join(settingsDir, "libraries.json"), "utf8")));
    expect(parsed).not.toMatch(/token|password|secret|host|url/i);
    await h.close();
  });

  it("the library files the store writes into a Shared library hold no token either", async () => {
    const h = await makeHarness("shared");
    await h.store.create("A.md", enc("a"));
    await h.store.delete("A.md");
    for (const p of h.files()) expect(new TextDecoder().decode(h.fake!.read(`Shared/Plant/${p}`)!)).not.toContain(h.fake!.token);
    await h.close();
  });
});
