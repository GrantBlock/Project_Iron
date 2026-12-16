// SPDX-License-Identifier: AGPL-3.0-only
// NR9 (SPEC N7, C4): core's private CA. The key comes from ca.key (systemd LoadCredential); core only reads it,
// never writes or logs it. The root (10 years) is created once and its public PEM stored under the data dir;
// the host leaf (90 days) lives in memory and is renewed when 30 days or fewer remain, without a listener restart.
import { X509Certificate, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import type { Clock } from "../identity";
import { issueCertificate } from "./x509";

export interface TlsOptions { caKeyPath: string; hostName: string; tailnetIp?: string }

const DAY = 86_400_000;
export const ROOT_DAYS = 3650;
export const LEAF_DAYS = 90;
export const RENEW_BEFORE_DAYS = 30;
const BACKDATE_MS = 3_600_000; // (A) one hour of clock skew allowance on notBefore
export const ROOT_CN = "Netting private CA"; // (A)

export interface TlsContext { key: string; cert: string }

export interface TlsManager {
  /** Reads ca.key, loads or creates the root, issues the first leaf. Idempotent. Throws naming ca.key when unreadable. */
  load(): void;
  rootPem(): string | undefined;
  context(): TlsContext;
  leafNotAfter(): number;
  /** Issues a new leaf when RENEW_BEFORE_DAYS or fewer remain; returns true when it did. */
  renewIfDue(): boolean;
  /** Called with the new context after each renewal. */
  onRenew(fn: (ctx: TlsContext) => void): void;
}

const spki = (k: KeyObject) => (k.type === "public" ? k : createPublicKey(k)).export({ type: "spki", format: "der" }).toString("base64");

export function createTlsManager(o: TlsOptions & { dataDir: string; clock: Clock; log?: (msg: string) => void }): TlsManager {
  if (!o.hostName) throw new Error("tls.hostName is required");
  if (o.tailnetIp && !isIP(o.tailnetIp)) throw new Error("tls.tailnetIp is not an IP address");
  let caKey: KeyObject | undefined;
  let root: { pem: string; cert: X509Certificate } | undefined;
  let leaf: (TlsContext & { notAfter: number }) | undefined;
  const listeners: Array<(ctx: TlsContext) => void> = [];
  const log = o.log ?? (() => {});
  const rootFile = join(o.dataDir, "tls", "ca.crt"); // (A) <dataDir>/tls/ca.crt

  function readKey(): KeyObject {
    let pem: Buffer;
    try { pem = readFileSync(o.caKeyPath); } catch (e) {
      throw new Error(`cannot read the Netting CA key (ca.key) at ${o.caKeyPath}: ${(e as NodeJS.ErrnoException).code ?? "read error"}`);
    }
    let key: KeyObject;
    try { key = createPrivateKey(pem); } catch { throw new Error(`the Netting CA key (ca.key) at ${o.caKeyPath} is not a PEM private key`); }
    finally { pem.fill(0); }
    if (key.asymmetricKeyType !== "ec" && key.asymmetricKeyType !== "rsa") throw new Error(`the Netting CA key (ca.key) must be EC or RSA, not ${key.asymmetricKeyType}`);
    return key;
  }

  /** The stored root is reused while it carries this key's public part and outlives a full leaf. */
  function loadOrCreateRoot(key: KeyObject): { pem: string; cert: X509Certificate } {
    const now = o.clock.now();
    if (existsSync(rootFile)) {
      try {
        const pem = readFileSync(rootFile, "utf8");
        const cert = new X509Certificate(pem);
        if (cert.ca && spki(cert.publicKey) === spki(key) && Date.parse(cert.validTo) > now + LEAF_DAYS * DAY) return { pem, cert };
        log("netting CA: stored root does not match ca.key or expires soon; creating a new root");
      } catch { log("netting CA: stored root is unreadable; creating a new root"); }
    }
    const notBefore = now - BACKDATE_MS;
    const pem = issueCertificate({ subjectCn: ROOT_CN, subjectKey: key, issuerCn: ROOT_CN, issuerKey: key, notBefore, notAfter: notBefore + ROOT_DAYS * DAY + BACKDATE_MS, ca: true });
    mkdirSync(join(o.dataDir, "tls"), { recursive: true, mode: 0o755 });
    writeFileSync(rootFile + ".tmp", pem, { mode: 0o644 });
    renameSync(rootFile + ".tmp", rootFile);
    log(`netting CA: root certificate created at ${rootFile}`);
    return { pem, cert: new X509Certificate(pem) };
  }

  function issueLeaf(): void {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const notBefore = o.clock.now() - BACKDATE_MS;
    const notAfter = Math.min(notBefore + LEAF_DAYS * DAY, Date.parse(root!.cert.validTo));
    const cert = issueCertificate({
      subjectCn: o.hostName, subjectKey: privateKey, issuerCn: ROOT_CN, issuerKey: caKey!, notBefore, notAfter, ca: false,
      dnsNames: [...new Set([o.hostName, "localhost"])], ips: [...new Set([...(o.tailnetIp ? [o.tailnetIp] : []), "127.0.0.1"])],
    });
    leaf = { key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), cert, notAfter };
    log(`netting CA: host certificate issued for ${o.hostName}, valid until ${new Date(notAfter).toISOString()}`);
  }

  const ensure = () => { if (!leaf) throw new Error("TLS is not loaded"); return leaf; };

  return {
    load() {
      if (leaf) return;
      const key = readKey();
      root = loadOrCreateRoot(key);
      caKey = key;
      issueLeaf();
    },
    rootPem: () => root?.pem,
    context: () => { const l = ensure(); return { key: l.key, cert: l.cert }; },
    leafNotAfter: () => ensure().notAfter,
    renewIfDue() {
      if (!leaf || leaf.notAfter - o.clock.now() > RENEW_BEFORE_DAYS * DAY) return false;
      issueLeaf();
      const ctx = { key: leaf.key, cert: leaf.cert };
      for (const fn of listeners) fn(ctx);
      return true;
    },
    onRenew: (fn) => { listeners.push(fn); },
  };
}
