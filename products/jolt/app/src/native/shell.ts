// SPDX-License-Identifier: AGPL-3.0-only
// T1: the shell's small security decisions as pure functions, so they are unit-tested (Collide's src/native/shell.ts,
// renamed for Jolt). Used by electron/main.cjs.
import { agentAddress } from "./agentClient";

/** The app's name: the window title, the tray tooltip and (as `productName` in package.json) the user-data folder. */
export const APP_NAME = "Jolt";

/** The scheme the packaged page is served from (jolt://app/). */
export const SCHEME = "jolt";

/** The part of `node:path` that `distFile` uses (`path`, `path.win32` or `path.posix`). */
export interface PathLike {
  sep: string;
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
  isAbsolute(p: string): boolean;
}

const DEV_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * The dev server address from `JOLT_DEV_URL`, or undefined if it is anything
 * but plain http on this machine (`http://localhost[:port]` or `http://127.0.0.1[:port]`).
 */
export function devServerUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" || !DEV_HOSTS.has(url.hostname) || url.username || url.password) return undefined;
  return url.toString();
}

/**
 * True when both URLs have the same scheme, host and port. Compared part by part:
 * `URL.origin` is the string "null" for jolt://, file:// and data: alike, so
 * comparing origins would treat them all as one.
 */
export function sameOrigin(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    return ua.protocol === ub.protocol && ua.host !== "" && ua.host === ub.host;
  } catch {
    return false;
  }
}

/** Maps a jolt://app/... request to a file inside `dist`, or null if it would leave it. */
export function distFile(path: PathLike, dist: string, requestUrl: string): string | null {
  let file: string;
  try {
    const { protocol, host, pathname } = new URL(requestUrl);
    if (protocol !== `${SCHEME}:` || host !== "app") return null;
    // Node's URL leaves an empty path on a non-special scheme (jolt://app); Chromium sends "/".
    file = path.join(dist, decodeURIComponent(pathname === "/" || pathname === "" ? "/index.html" : pathname));
  } catch {
    return null;
  }
  const rel = path.relative(dist, file);
  if (rel === "" || rel.split(path.sep)[0] === ".." || path.isAbsolute(rel)) return null;
  return file;
}

/** True only for an unpackaged app started with JOLT_E2E=1: the main-process test hook (reference/HOOK.md). */
export function testHookEnabled(isPackaged: boolean, env: Record<string, string | undefined>): boolean {
  return !isPackaged && env.JOLT_E2E === "1";
}

/**
 * T3: `JOLT_AGENT_URL` (unpackaged only, like JOLT_FAKES): the Agent this app talks to instead of the default or its own
 * fakes. Loopback http only; anything else is ignored (undefined).
 */
export function agentUrlFromEnv(isPackaged: boolean, env: Record<string, string | undefined>): string | undefined {
  if (isPackaged) return undefined;
  return agentAddress(env.JOLT_AGENT_URL);
}

/** T2: true only for an unpackaged app started with JOLT_FAKES=1: main starts the in-process fake core and Agent
 *  (test/fakes, dist-electron/fakes.cjs) and points the Agent client at them. A packaged app never does.
 *  T3: never with JOLT_AGENT_URL set (that app joins another Agent and starts no fakes of its own). */
export function fakesEnabled(isPackaged: boolean, env: Record<string, string | undefined>): boolean {
  return !isPackaged && env.JOLT_FAKES === "1" && agentUrlFromEnv(isPackaged, env) === undefined;
}
