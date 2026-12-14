// SPDX-License-Identifier: AGPL-3.0-only
// T14: the OS credential stores behind `registerIpc`'s `credentials` (test/T14-CONTRACT.md "The credential bridge"). Main process.
//   - createSafeStorageCredentials: the real one (Planner (A)): Electron `safeStorage` encrypts each secret with the OS keychain
//     (Windows DPAPI, macOS Keychain, libsecret / kwallet on Linux); `<userData>/credentials.bin` keeps only the encrypted blobs.
//     When the OS gives no real encryption (no keychain, or Linux's "basic_text" fallback) there is no store: a key is refused.
//   - createFileCredentials: the fake for the Electron tests only (DISTILL_FAKE_CREDENTIALS_FILE, unpackaged with DISTILL_E2E=1),
//     a JSON object { account: secret } in a file outside userData.
// Neither ever logs, and no error text carries a secret. Review r1 should-fix 3: a damaged file (not JSON, empty, not an object) never
// blocks a set or a delete: both start again from an empty object and write a valid file; get still reports the damage.
import { dirname, join } from "node:path";
import type { CredentialStore } from "./store";

type Fs = typeof import("node:fs");

/** The part of Electron's safeStorage this uses. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
  getSelectedStorageBackend?(): string;
}

const ACCOUNT = /^[a-z0-9-]{1,64}$/;
const account = (a: string) => {
  if (!ACCOUNT.test(a)) throw new Error("invalid: credential account");
  return a;
};

class DamagedStore extends Error {}

/** A JSON object file of strings, written atomically (temp file in the same folder, then rename). */
function jsonFile(fs: Fs, file: string) {
  let seq = 0;
  return {
    /** For a set or a delete: a damaged file is replaced, so it counts as empty; a file that cannot be read at all still throws. */
    readForWrite(): Record<string, string> {
      try {
        return this.read();
      } catch (e) {
        if (e instanceof DamagedStore) return {};
        throw e;
      }
    },
    read(): Record<string, string> {
      let text: string;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
        throw new Error("The credential store could not be read.", { cause: e });
      }
      try {
        const o = JSON.parse(text) as unknown;
        if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("bad");
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(o)) if (typeof v === "string") out[k] = v;
        return out;
      } catch {
        throw new DamagedStore("The credential store is damaged.");
      }
    },
    write(o: Record<string, string>) {
      fs.mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}-${++seq}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(o, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
        fs.renameSync(tmp, file);
      } catch {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          /* nothing left */
        }
        throw new Error("The credential store could not be written.");
      }
    },
  };
}

/** True when the file is there but damaged (a delete then writes a valid file in its place). */
function isDamaged(f: ReturnType<typeof jsonFile>): boolean {
  try {
    f.read();
    return false;
  } catch (e) {
    return e instanceof DamagedStore;
  }
}

/** The fake OS store of the Electron tests: secrets in plain JSON in `file` (the test's own folder, never userData). */
export function createFileCredentials(fs: Fs, file: string): CredentialStore {
  const f = jsonFile(fs, file);
  return {
    async get(a) {
      return f.read()[account(a)] ?? null;
    },
    async set(a, secret) {
      const o = f.readForWrite();
      o[account(a)] = secret;
      f.write(o);
    },
    async delete(a) {
      const damaged = isDamaged(f);
      const o = f.readForWrite();
      if (!(account(a) in o) && !damaged) return;
      delete o[a];
      f.write(o);
    },
  };
}

/** The real store: Electron safeStorage, blobs in `<settingsDir>/credentials.bin` (base64 of the OS-encrypted bytes, per account). */
export function createSafeStorageCredentials(deps: { fs: Fs; settingsDir: string; safeStorage: SafeStorageLike }): CredentialStore {
  const { safeStorage } = deps;
  const f = jsonFile(deps.fs, join(deps.settingsDir, "credentials.bin"));
  const usable = (): boolean => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      const backend = safeStorage.getSelectedStorageBackend?.();
      return backend !== "basic_text" && backend !== "unknown";
    } catch {
      return false;
    }
  };
  const need = () => {
    if (!usable()) throw new Error("No OS credential store is available on this computer.");
  };
  return {
    async get(a) {
      const blob = f.read()[account(a)];
      if (blob === undefined) return null;
      need();
      try {
        return safeStorage.decryptString(Buffer.from(blob, "base64"));
      } catch {
        throw new Error("The stored credential could not be decrypted.");
      }
    },
    async set(a, secret) {
      need();
      let blob: string;
      try {
        blob = safeStorage.encryptString(secret).toString("base64");
      } catch {
        throw new Error("The OS credential store refused the secret.");
      }
      const o = f.readForWrite();
      o[account(a)] = blob;
      f.write(o);
    },
    async delete(a) {
      const damaged = isDamaged(f);
      const o = f.readForWrite();
      if (!(account(a) in o) && !damaged) return;
      delete o[a];
      f.write(o);
    },
  };
}
