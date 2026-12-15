// SPDX-License-Identifier: AGPL-3.0-only
// T13: what a host page may pass to `mountDistill` (test/T13-CONTRACT.md "Names used by Vitest"). Pure; a reason never contains the token.
import { z } from "zod";
import { AURA_GROUNDS } from "../shell/prefs";

export interface MountOptions {
  host: { url: string; token?: string; getToken?: () => Promise<string> };
  theme: "system" | "light" | "dark" | "aura";
  aura?: string;
  libraries?: { id: string; name: string; root: string }[];
  onNavigate?: (to: { to: "home" }) => void;
}

const fn = z.custom<(...a: unknown[]) => unknown>((v) => typeof v === "function", { message: "must be a function" });
const hostUrl = z.string().refine((s) => {
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && !u.username && !u.password && !u.search && !u.hash && !s.includes("?") && !s.includes("#") && /^https?:\/\//i.test(s);
  } catch {
    return false;
  }
}, "must be an absolute http(s) address with no credentials, query or hash");
const schema = z
  .object({
    host: z
      .object({ url: hostUrl, token: z.string().min(1).max(4096).optional(), getToken: fn.optional() })
      .strict()
      .refine((h) => h.token !== undefined || h.getToken !== undefined, { message: "a token or a getToken function is needed", path: ["token"] }),
    theme: z.enum(["system", "light", "dark", "aura"]).default("system"),
    aura: z.enum(AURA_GROUNDS).optional(),
    libraries: z.array(z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200), root: z.string().min(1).max(4096) }).strict()).optional(),
    onNavigate: fn.optional(),
  })
  .strict();

export function parseMountOptions(raw: unknown): { ok: true; options: MountOptions } | { ok: false; reason: string } {
  const r = schema.safeParse(raw);
  if (r.success) return { ok: true, options: r.data as MountOptions };
  // The reason names the option and what is wrong with it, never a value (the token may be one).
  const issue = r.error.issues[0];
  const where = issue && issue.path.length ? issue.path.join(".") : "options";
  const what = issue?.code === "unrecognized_keys" ? `unknown option ${(issue as { keys?: string[] }).keys?.map((k) => k.slice(0, 40)).join(", ") ?? ""}` : (issue?.message ?? "invalid");
  const reason = `Distill mount options: ${where}: ${what}`;
  const token = typeof raw === "object" && raw && typeof (raw as { host?: { token?: unknown } }).host?.token === "string" ? (raw as { host: { token: string } }).host.token : "";
  return { ok: false, reason: token && reason.includes(token) ? "Distill mount options: invalid (the token is not shown)" : reason };
}
