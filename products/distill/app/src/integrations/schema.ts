// SPDX-License-Identifier: AGPL-3.0-only
// T9: the shapes the Agent and the Netting core answer with (test/T9-CONTRACT.md "The platform", "Fake core routes"), checked
// with zod in the main process (src/native/integrations.ts) and again in the page (src/platform/desktop.ts).
import { z } from "zod";

/** A Jolt path after the scope: not empty, no ".." segment, no backslash, no NUL. */
export const joltPath = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.includes("\0") && !p.split("/").some((s) => s === ".."), "not a Jolt path");
export const joltPick = z.object({ scope: z.enum(["local", "shared"]), path: joltPath, name: z.string().min(1).max(1024), device: z.string().max(200).optional() });
export const pickReply = z.object({ pick: joltPick.nullable() });
export const pickRequest = z.object({ types: z.array(z.string().min(1).max(100)).min(1).max(50) });

export const integrationStatus = z.object({ agent: z.boolean(), host: z.boolean() });

/** A clip as the host lists it (already past the secret filter: `secret` is not read here). */
export const hostClip = z
  .object({
    id: z.string().min(1).max(200),
    kind: z.enum(["text", "markdown", "code", "image"]),
    text: z.string().max(1_000_000).optional(),
    mime: z.string().max(100).optional(),
    dataBase64: z.string().optional(),
    app: z.string().max(200),
    device: z.string().max(200),
    createdAt: z.string().max(100),
  })
  .refine((c) => (c.kind === "image" ? typeof c.dataBase64 === "string" && c.dataBase64.length > 0 : typeof c.text === "string"), "a clip needs its text, an image its data");
export type HostClip = z.infer<typeof hostClip>;

export const fragSessionInfo = z.object({
  id: z.string().min(1).max(200),
  title: z.string().max(1000),
  startedAt: z.string().max(100),
  endedAt: z.string().max(100).optional(),
  device: z.string().max(200),
  shots: z.number().int().min(0),
});
export const hostShot = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(1024), mime: z.string().max(100), dataBase64: z.string().min(1) });
export const hostFragSession = z.object({
  id: z.string().min(1).max(200),
  title: z.string().max(1000),
  startedAt: z.string().max(100),
  endedAt: z.string().max(100).optional(),
  device: z.string().max(200),
  summary: z.string().max(1_000_000),
  shots: z.array(hostShot),
});
export type HostFragSession = z.infer<typeof hostFragSession>;

/** A clip flagged secret by Jolt: `secret` set to anything but false (A, the same rule as `listableClips`). */
export const isFlagged = (c: unknown): boolean => typeof c === "object" && c !== null && "secret" in c && (c as { secret?: unknown }).secret !== undefined && (c as { secret?: unknown }).secret !== false;
