// SPDX-License-Identifier: Apache-2.0
// The .jolt manifest (`manifest.json`, rev 3 field names from products/netting/README.md ".jolt file format"; shapes (A)).
import { z } from "zod";
import { isSafePath } from "./paths";

const isoDate = z
  .string()
  .refine((s) => s.includes("T") && Number.isFinite(Date.parse(s)), { message: "an ISO 8601 date-time" });
const safePath = z.string().refine(isSafePath, { message: "a safe entry path" });

export const ItemSchema = z.looseObject({
  path: safePath,
  kind: z.string().optional(),
  title: z.string().optional(),
  addedAt: isoDate.optional(),
});

export const ManifestSchema = z.looseObject({
  formatVersion: z.literal(1),
  id: z.string().min(1),
  ownerApp: z.enum(["collide", "frag"]).optional(),
  title: z.string().min(1),
  sourceDevice: z.string().min(1),
  sessionRef: z.string().optional(),
  created: isoDate,
  modified: isoDate,
  version: z.number().int().min(1),
  primary: safePath.optional(),
  items: z.array(ItemSchema).default([]),
});

export type Manifest = z.infer<typeof ManifestSchema>;
export type ManifestItem = z.infer<typeof ItemSchema>;
export type JoltKind = "generic" | "app-session";

/** ownerApp present (collide | frag) = an app-session; absent = generic. */
export function kindOf(m: Manifest): JoltKind {
  return m.ownerApp === "collide" || m.ownerApp === "frag" ? "app-session" : "generic";
}

export const isIsoDate = (s: unknown): s is string => isoDate.safeParse(s).success;
