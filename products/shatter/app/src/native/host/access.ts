// T2: the Shatter host's access password, kept only as a salted scrypt hash ("scrypt$<salt>$<hash>", base64) in the
// user-data folder (%APPDATA%/Shatter/access.json). Shatter files never hold it. `crypto` is passed in.
type Crypto = Pick<typeof import("node:crypto"), "randomBytes" | "scryptSync" | "timingSafeEqual">;
/** What the async check needs (the host server: a wrong key never stalls the event loop). */
type AsyncCrypto = Pick<typeof import("node:crypto"), "scrypt" | "timingSafeEqual">;

const PREFIX = "scrypt";
const KEY_LEN = 32;

export function hashPassword(password: string, crypto: Crypto): string {
  if (typeof password !== "string" || password.length === 0) throw new Error("The access password is empty. Type a password, then save again.");
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LEN);
  return `${PREFIX}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/** The salt and hash of a stored value, or null when it is malformed. */
function parseStored(password: unknown, stored: unknown): { salt: Buffer; want: Buffer } | null {
  if (typeof password !== "string" || !password || typeof stored !== "string") return null;
  const [prefix, saltB64, hashB64, ...rest] = stored.split("$");
  if (prefix !== PREFIX || !saltB64 || !hashB64 || rest.length) return null;
  const salt = Buffer.from(saltB64, "base64");
  const want = Buffer.from(hashB64, "base64");
  return salt.length < 8 || want.length !== KEY_LEN ? null : { salt, want };
}

export function verifyPassword(password: string, stored: string, crypto: Crypto): boolean {
  try {
    const p = parseStored(password, stored);
    return p ? crypto.timingSafeEqual(crypto.scryptSync(password, p.salt, KEY_LEN), p.want) : false;
  } catch {
    return false;
  }
}

/** verifyPassword with the async scrypt (off the main thread's event loop). Never rejects. */
export function verifyPasswordAsync(password: string, stored: string, crypto: AsyncCrypto): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const p = parseStored(password, stored);
      if (!p) return resolve(false);
      crypto.scrypt(password, p.salt, KEY_LEN, (err, got) => {
        try {
          resolve(!err && crypto.timingSafeEqual(got, p.want));
        } catch {
          resolve(false);
        }
      });
    } catch {
      resolve(false);
    }
  });
}

/** access.json in the user-data folder: { hash } of the host's access password (never the password). */
export interface AccessFileDeps {
  fs: { existsSync(p: string): boolean; readFileSync(p: string, encoding: "utf8"): string; writeFileSync(p: string, data: string, encoding: "utf8"): void; mkdirSync(p: string, options: { recursive: true }): unknown; rmSync(p: string, options: { force: true }): void };
  path: { join(...parts: string[]): string };
  crypto: Crypto;
  userData: () => string;
}

export const ACCESS_FILE = "access.json";

export interface AccessStore {
  /** The stored hash, or null when no password is set (or the file is unreadable). */
  hash(): string | null;
  /** Hash and store a new password ("" clears it). */
  set(password: string): void;
}

export function createAccessStore(deps: AccessFileDeps): AccessStore {
  const file = () => deps.path.join(deps.userData(), ACCESS_FILE);
  return {
    hash() {
      try {
        if (!deps.fs.existsSync(file())) return null;
        const v = JSON.parse(deps.fs.readFileSync(file(), "utf8")) as { hash?: unknown };
        return typeof v?.hash === "string" && v.hash.startsWith(`${PREFIX}$`) ? v.hash : null;
      } catch {
        return null;
      }
    },
    set(password) {
      if (password === "") {
        deps.fs.rmSync(file(), { force: true });
        return;
      }
      const hash = hashPassword(password, deps.crypto);
      deps.fs.mkdirSync(deps.userData(), { recursive: true });
      deps.fs.writeFileSync(file(), `${JSON.stringify({ hash }, null, 2)}\n`, "utf8");
    },
  };
}
