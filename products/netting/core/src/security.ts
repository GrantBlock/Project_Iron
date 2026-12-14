// SPDX-License-Identifier: AGPL-3.0-only
// NT15 security helpers (SPEC 6, NA2, NA14): wildcard-bind guard, Host allowlist (421), constant-time hash compare,
// bounded brute-force map, Fastify logger options that never log credentials.
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { FastifyInstance, FastifyServerOptions } from "fastify";

export const BODY_LIMIT = 1_048_576; // 1 MB JSON (A)
export const BRUTE_MAX_ENTRIES = 10_000; // (A) oldest evicted first

const HOSTNAME = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/i;

/**
 * Bind guard (NA2, review r1 B1): an allowlist, not a denylist. Accepts only a strict IP (`net.isIP`, which
 * rejects inet_aton forms like `0x0`, `0`, `1.2.3`, leading zeros) that is not unspecified after normalising
 * (incl. IPv4-mapped `::ffff:0.0.0.0`), or a letter-led hostname.
 */
export function isBindableHost(host: string): boolean {
  if (typeof host !== "string") return false;
  let h = host.trim();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  const v = isIP(h);
  if (v === 4) return h !== "0.0.0.0";
  if (v === 6) {
    let canon: string;
    try { canon = new URL(`http://[${h}]/`).hostname.slice(1, -1); } catch { return false; }
    return canon !== "::" && canon !== "::ffff:0:0";
  }
  return HOSTNAME.test(h);
}

export function assertNotWildcard(host: string): void {
  if (!isBindableHost(host)) throw new Error("Refusing to bind: not a specific IP or hostname (wildcard or malformed); bind loopback or the tailnet IP");
}

/** Lowercase, trailing dot removed, port stripped, brackets kept off IPv6. */
export function normHost(h: string, stripPort: boolean): string {
  let s = h.trim().toLowerCase();
  if (s.startsWith("[")) {
    // "[v6]" or "[v6]:port" only; anything after "]" other than a port keeps the raw value (never matches).
    const m = /^\[([^\]]*)\](?::\d*)?$/.exec(s);
    if (m && (stripPort || !s.includes("]:"))) s = m[1];
    else if (!m) return s;
  } else if (stripPort && s.split(":").length === 2) {
    s = s.slice(0, s.indexOf(":"));
  }
  return s.endsWith(".") ? s.slice(0, -1) : s;
}

/** onRequest hook (registered first: before auth and routing) answering 421 for any Host not exactly listed. */
export function registerHostGuard(app: FastifyInstance, allowedHosts: string[]): void {
  const allowed = new Set(allowedHosts.map((h) => normHost(h, false)).filter((h) => h !== ""));
  app.addHook("onRequest", async (req, reply) => {
    const raw = req.headers.host;
    const h = typeof raw === "string" ? normHost(raw, true) : "";
    if (h === "" || !allowed.has(h)) {
      return reply.code(421).send({ code: "misdirected", message: "This host name is not served here" });
    }
  });
}

/** Constant-time compare of two hex digests; false (never throws) on empty, odd, non-hex or length mismatch. */
export function safeEqualHash(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const hex = /^(?:[0-9a-fA-F]{2})+$/;
  if (!hex.test(a) || !hex.test(b) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** Insertion-ordered map capped at `max` entries; the oldest is evicted first. */
/** With `keep`, entries it returns true for (e.g. locked-out addresses) are evicted only when nothing else is (review r1 N1). */
export class BoundedMap<K, V> extends Map<K, V> {
  constructor(private readonly max: number, private readonly keep?: (v: V) => boolean) { super(); }
  override set(k: K, v: V): this {
    if (!this.has(k)) while (this.size >= this.max) this.delete(this.victim());
    return super.set(k, v);
  }
  private victim(): K {
    if (this.keep) for (const [k, v] of this) if (!this.keep(v)) return k;
    return this.keys().next().value as K;
  }
}

export interface LoggerOption { level: string; stream: { write(msg: string): void } }

/** Fastify logger config: Authorization (and cookies) redacted, URLs logged without query strings, no bodies. */
export function fastifyLogger(l?: LoggerOption): FastifyServerOptions["logger"] {
  if (!l) return false;
  return {
    level: l.level,
    stream: l.stream,
    redact: { paths: ["req.headers.authorization", "req.headers.cookie", "headers.authorization"], censor: "[redacted]" },
    serializers: {
      req: (r: { method?: string; url?: string; ip?: string }) => ({ method: r.method, url: String(r.url ?? "").split("?")[0], remoteAddress: r.ip }),
      res: (r: { statusCode?: number }) => ({ statusCode: r.statusCode }),
      // no stack, no raw input: messages are our own fixed strings or Fastify's codes
      err: (e: { name?: string; code?: string; message?: string; statusCode?: number }) => ({ type: String(e?.name ?? "Error"), message: String(e?.code ?? e?.name ?? "error"), stack: "", statusCode: e?.statusCode }),
    },
  };
}
