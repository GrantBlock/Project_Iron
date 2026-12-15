// SPDX-License-Identifier: AGPL-3.0-only
// T13: the token handshake with the Hoard page that frames Distill (test/T13-CONTRACT.md, ISSUES 85, A). Pure. Only a same-origin answer counts.
export const TOKEN_REQUEST = Object.freeze({ type: "distill:token-request", version: 1 }) as { type: "distill:token-request"; version: 1 };

const isHttp = (s: string) => {
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password;
  } catch {
    return false;
  }
};

/** `{ type: "hoard:session", version: 1, token, host? }` from `selfOrigin` only; anything else is null. */
export function parseSessionMessage(data: unknown, origin: string, selfOrigin: string): { token: string; host?: string } | null {
  if (!origin || origin === "null" || origin !== selfOrigin) return null;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  for (const k of Object.keys(d)) if (!["type", "version", "token", "host"].includes(k)) return null;
  if (d.type !== "hoard:session" || d.version !== 1) return null;
  if (typeof d.token !== "string" || d.token.length === 0 || d.token.length > 4096) return null;
  if (d.host === undefined) return { token: d.token };
  if (typeof d.host !== "string" || !isHttp(d.host)) return null;
  return { token: d.token, host: d.host };
}
