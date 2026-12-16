// SPDX-License-Identifier: AGPL-3.0-only
// NR9: a small DER builder for the two certificates core issues (its private root and the host leaf).
// Node has X509Certificate for reading but no API for writing; no dependency in the lockfile does this (A, ticket NR9 item 4).
import { createHash, createPublicKey, randomBytes, sign, type KeyObject } from "node:crypto";
import { isIP } from "node:net";

function len(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag: number, body: Buffer): Buffer => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
const explicit = (n: number, inner: Buffer) => tlv(0xa0 | n, inner);
const octets = (b: Buffer) => tlv(0x04, b);
const bitString = (b: Buffer) => tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
/** A one-byte named-bit BIT STRING (keyUsage): value bits and the count of unused trailing bits. */
const flags = (value: number, unused: number) => tlv(0x03, Buffer.from([unused, value]));
const bool = (v: boolean) => tlv(0x01, Buffer.from([v ? 0xff : 0]));
const NULL = Buffer.from([0x05, 0x00]);
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, "utf8"));

function integer(b: Buffer): Buffer {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0 && (b[i + 1]! & 0x80) === 0) i++;
  const body = b.subarray(i);
  return tlv(0x02, body[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), body]) : body);
}

function oid(dotted: string): Buffer {
  const p = dotted.split(".").map(Number);
  const out: number[] = [p[0]! * 40 + p[1]!];
  for (const n of p.slice(2)) {
    const chunk: number[] = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) chunk.unshift((v & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

/** UTCTime for 1950-2049, GeneralizedTime otherwise (RFC 5280 4.1.2.5); whole seconds. */
function time(ms: number): Buffer {
  const d = new Date(Math.floor(ms / 1000) * 1000);
  const iso = d.toISOString().replace(/[-:T]/g, "").slice(0, 14); // YYYYMMDDHHMMSS
  const y = d.getUTCFullYear();
  return y >= 1950 && y < 2050 ? tlv(0x17, Buffer.from(iso.slice(2) + "Z")) : tlv(0x18, Buffer.from(iso + "Z"));
}

const name = (cn: string) => seq(set(seq(oid("2.5.4.3"), utf8(cn))));

function ipBytes(ip: string): Buffer {
  if (isIP(ip) === 4) return Buffer.from(ip.split(".").map(Number));
  if (isIP(ip) !== 6 || ip.includes(".")) throw new Error(`not a plain IPv4 or IPv6 address: ${ip}`);
  const [head = "", tail] = ip.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const groups = [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
  return Buffer.from(groups.flatMap((g) => { const v = parseInt(g, 16); return [v >> 8, v & 0xff]; }));
}

function sigAlg(key: KeyObject): { alg: Buffer; hash: string | null } {
  switch (key.asymmetricKeyType) {
    case "ec": return { alg: seq(oid("1.2.840.10045.4.3.2")), hash: "sha256" }; // ecdsa-with-SHA256
    case "rsa": return { alg: seq(oid("1.2.840.113549.1.1.11"), NULL), hash: "sha256" }; // sha256WithRSAEncryption
    default: throw new Error(`the CA key must be EC or RSA (got ${key.asymmetricKeyType ?? "unknown"})`);
  }
}

/** Key identifier: SHA-1 of the DER SubjectPublicKeyInfo (RFC 5280 4.2.1.2 allows any unique method). */
const keyId = (pub: KeyObject): Buffer => createHash("sha1").update(pub.export({ type: "spki", format: "der" })).digest();

const ext = (id: string, critical: boolean, value: Buffer) => seq(oid(id), ...(critical ? [bool(true)] : []), octets(value));

export interface IssueInput {
  subjectCn: string;
  subjectKey: KeyObject; // public (or private: its public part is used)
  issuerCn: string;
  issuerKey: KeyObject; // private, signs
  notBefore: number;
  notAfter: number;
  ca: boolean;
  dnsNames?: string[];
  ips?: string[];
}

/** One X.509 v3 certificate as PEM. Root: subject = issuer, ca true. Leaf: ca false, SANs, serverAuth. */
export function issueCertificate(i: IssueInput): string {
  const pub = (k: KeyObject) => (k.type === "public" ? k : createPublicKey(k));
  const subjectPub = pub(i.subjectKey);
  const issuerPub = pub(i.issuerKey);
  const { alg, hash } = sigAlg(i.issuerKey);
  const serial = randomBytes(16); serial[0] = (serial[0]! & 0x7f) || 1;
  const exts: Buffer[] = [
    ext("2.5.29.19", true, i.ca ? seq(bool(true)) : seq()), // basicConstraints
    // keyUsage: CA keyCertSign + cRLSign (bits 5, 6); leaf digitalSignature (bit 0), plus keyEncipherment for RSA leaves.
    ext("2.5.29.15", true, i.ca ? flags(0x06, 1) : subjectPub.asymmetricKeyType === "rsa" ? flags(0xa0, 5) : flags(0x80, 7)),
    ext("2.5.29.14", false, octets(keyId(subjectPub))), // subjectKeyIdentifier
  ];
  if (!i.ca) {
    exts.push(ext("2.5.29.35", false, seq(tlv(0x80, keyId(issuerPub))))); // authorityKeyIdentifier
    exts.push(ext("2.5.29.37", false, seq(oid("1.3.6.1.5.5.7.3.1")))); // extKeyUsage serverAuth
    const names = [...(i.dnsNames ?? []).map((d) => tlv(0x82, Buffer.from(d, "ascii"))), ...(i.ips ?? []).map((ip) => tlv(0x87, ipBytes(ip)))];
    if (names.length) exts.push(ext("2.5.29.17", false, seq(...names))); // subjectAltName
  }
  const tbs = seq(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    alg,
    name(i.issuerCn),
    seq(time(i.notBefore), time(i.notAfter)),
    name(i.subjectCn),
    subjectPub.export({ type: "spki", format: "der" }),
    explicit(3, seq(...exts)),
  );
  const der = seq(tbs, alg, bitString(sign(hash, tbs, i.issuerKey)));
  const b64 = der.toString("base64").match(/.{1,64}/g)!.join("\n");
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}
