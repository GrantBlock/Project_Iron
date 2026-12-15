// SPDX-License-Identifier: AGPL-3.0-only
// NR2 (ISSUES 43 part 2): at setup core issues the speech service its `ai`-scope token into one file (0600, atomic by
// rename, never through a symlink). systemd hands it to netting-speech with LoadCredential. The value is never logged.
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";

/** (A) Planner default: core's own state dir (StateDirectory=netting). */
export const DEFAULT_SPEECH_TOKEN_PATH = "/var/lib/netting/speech-ai.token";
export const SPEECH_DEVICE = "speech";

/** Reads an existing regular file without following a symlink and re-tightens it to 0600. Undefined when absent. */
function readExisting(path: string): string | undefined {
  let st;
  try { st = lstatSync(path); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
  if (st.isSymbolicLink() || !st.isFile()) throw new Error("speech token path is not a regular file; refusing to touch it");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!fstatSync(fd).isFile()) throw new Error("speech token path is not a regular file; refusing to touch it");
    fchmodSync(fd, 0o600);
    return readFileSync(fd, "utf8").trim();
  } finally { closeSync(fd); }
}

/** Temp file in the same directory (O_EXCL, 0600), fsync, rename over the target. No temp is left on failure. */
function writeAtomic(path: string, value: string): void {
  const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString("hex")}.tmp`);
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    try {
      fchmodSync(fd, 0o600);
      writeSync(fd, value + "\n");
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(tmp, path);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* already gone */ }
    throw e;
  }
}

/**
 * Keeps an existing token file (mode re-tightened); else issues a fresh token through `issue` (which revokes any older
 * `speech` device) and writes it. Errors never carry the token.
 */
export function ensureSpeechToken(path: string, issue: () => string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o750 });
  const existing = readExisting(path);
  if (existing) return;
  writeAtomic(path, issue());
}
