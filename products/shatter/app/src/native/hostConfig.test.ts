// @vitest-environment node
// T2 review round 1 (Hrongar): the host server binds 127.0.0.1 unless host.json names one address; never a wildcard.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_BIND_ADDRESS, HOST_FILE, readBindAddress, validBindAddress } from "./hostConfig";
import { createRuntime } from "./runtime";
import { createSettings, DEFAULT_SETTINGS } from "./settings";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** node:http whose servers record the address they were asked to listen on. */
function recordingHttp(hosts: unknown[]): Pick<typeof http, "createServer"> {
  return {
    createServer: ((...args: Parameters<typeof http.createServer>) => {
      const srv = http.createServer(...args);
      const listen = srv.listen.bind(srv) as (...a: unknown[]) => http.Server;
      (srv as unknown as { listen: (...a: unknown[]) => http.Server }).listen = (...a: unknown[]) => {
        hosts.push(a[1]);
        return listen(...a);
      };
      return srv;
    }) as typeof http.createServer,
  };
}

async function hostWith(hostJson: string | null) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-bind-")));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  if (hostJson !== null) writeFileSync(path.join(dir, HOST_FILE), hostJson, "utf8");
  const settings = createSettings({ fs, path, userData: () => dir });
  settings.save({ ...DEFAULT_SETTINGS, port: 40000 + Math.floor(Math.random() * 20000) });
  const hosts: unknown[] = [];
  const rt = createRuntime({ fs, path, http: recordingHttp(hosts), crypto, home: () => dir, userData: () => dir, settings, onEvent: () => undefined });
  cleanups.push(() => rt.close());
  const st = await rt.setPassword("pw");
  return { hosts, st };
}

describe("host server bind address", () => {
  it("validBindAddress keeps one IP address and refuses wildcards and names", () => {
    expect(validBindAddress(" 100.64.1.2 ")).toBe("100.64.1.2");
    expect(validBindAddress("fd7a:115c:a1e0::1")).toBe("fd7a:115c:a1e0::1");
    for (const bad of ["0.0.0.0", "::", "0:0:0:0:0:0:0:0", "", "localhost", "256.1.1.1", "1.2.3", 5, null]) expect(validBindAddress(bad), String(bad)).toBeNull();
  });

  it("readBindAddress: 127.0.0.1 unless host.json has a valid address", () => {
    const files: Record<string, string> = {};
    const deps = { fs: { existsSync: (p: string) => p in files, readFileSync: (p: string) => files[p] }, path, userData: () => "/u" };
    expect(readBindAddress(deps)).toBe(DEFAULT_BIND_ADDRESS);
    files[path.join("/u", HOST_FILE)] = '{"bindAddress":"0.0.0.0"}';
    expect(readBindAddress(deps)).toBe("127.0.0.1");
    files[path.join("/u", HOST_FILE)] = "{not json";
    expect(readBindAddress(deps)).toBe("127.0.0.1");
    files[path.join("/u", HOST_FILE)] = '{"bindAddress":"100.64.0.7"}';
    expect(readBindAddress(deps)).toBe("100.64.0.7");
  });

  it("the runtime listens on 127.0.0.1 by default, never 0.0.0.0", async () => {
    const plain = await hostWith(null);
    expect(plain.st.server).toBe("listening");
    expect(plain.hosts).toEqual(["127.0.0.1"]);
    const wildcard = await hostWith('{"bindAddress":"0.0.0.0"}');
    expect(wildcard.hosts).toEqual(["127.0.0.1"]);
  });
});
