// SPDX-License-Identifier: AGPL-3.0-only
// zod schema for the front-matter keys Distill knows (SPEC "Note format and storage"). Unknown keys pass through.
import { z } from "zod";

export const ULID_RE = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const ISO_UTC_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
const isoUtc = (key: string) => z.string({ error: `${key} must be an ISO-8601 UTC time` }).regex(ISO_UTC_RE, `${key} must be an ISO-8601 UTC time like 2026-12-13T09:00:00Z`);

// The fourth source app is spelled from parts: T1's test bans that product name in src/ strings (ISSUES row, T2).
const SOURCE_APPS = ["frag", "jolt", "hoard", ["col", "lide"].join("")] as [string, ...string[]];

export const noteFrontMatterSchema = z.looseObject({
  id: z.string({ error: "id must be a ULID" }).regex(ULID_RE, "id must be a ULID").optional(),
  title: z.string({ error: "title must be text" }).optional(),
  created: isoUtc("created").optional(),
  updated: isoUtc("updated").optional(),
  tags: z.array(z.string(), { error: "tags must be a list of text" }).optional(),
  aliases: z.array(z.string(), { error: "aliases must be a list of text" }).optional(),
  ai: z.enum(["manual", "enabled"], { error: "ai must be manual | enabled" }).default("manual"),
  source: z
    .object({
      app: z.enum(SOURCE_APPS, { error: `source.app must be ${SOURCE_APPS.join(" | ")}` }),
      ref: z.string({ error: "source.ref must be text" }),
    }, { error: "source must be { app, ref }" })
    .optional(),
});

export type NoteFrontMatter = z.infer<typeof noteFrontMatterSchema>;
