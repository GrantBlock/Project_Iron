// T4: the Clip object (SPEC.md "Data model"), its zod schemas and the labels shared by the host (host/clips.ts,
// host/server.ts), the Connected PC client (client/index.ts), the Collide watcher (collide/) and the renderer.
// No Node or Electron imports: the renderer imports this file too.
import { z } from "zod";

export const CLIP_TYPES = ["text", "markdown", "image", "snip", "file"] as const;
export const CLIP_ORIGINS = ["collide", "claude-app", "chatgpt-app", "claude-code", "other-app"] as const;
export type ClipType = (typeof CLIP_TYPES)[number];
export type ClipOrigin = (typeof CLIP_ORIGINS)[number];

/** How the app names each origin (visible text in the Clipboard list). */
export const ORIGIN_LABEL: Record<ClipOrigin, string> = {
  collide: "Collide",
  "claude-app": "Claude app",
  "chatgpt-app": "ChatGPT app",
  "claude-code": "Claude Code",
  "other-app": "Other app",
};

/** A snip clip's files, in this order (Collide's markup folder). */
export const SNIP_FILES = ["source.png", "annotations.json", "export.png"] as const;
export const SNIP_REQUIRED = ["source.png", "annotations.json"] as const;
/** D20: a file larger than this is never pinned; the clip is listed for peer pull only. */
export const PIN_LIMIT_BYTES = 100 * 1024 * 1024;

const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString() === s, "not an ISO 8601 time");

/** One file name: no folder parts, no "..", no leading ".". */
export function isSafeFileName(name: string): boolean {
  return typeof name === "string" && name.length > 0 && name.length <= 200 && !/[/\\\0]/.test(name) && !name.startsWith(".") && !name.includes("..");
}
/** A Markdown clip's file name: one plain "*.md" name. */
export const isMarkdownName = (name: string) => isSafeFileName(name) && /\.md$/i.test(name);

export const ClipSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  sessionId: z.string().min(1).max(128),
  type: z.enum(CLIP_TYPES),
  origin: z.enum(CLIP_ORIGINS),
  name: z.string().min(1).max(200),
  sourcePC: z.string().min(1).max(128),
  createdAt: iso,
  scope: z.literal("communal"),
  pullOnly: z.boolean(),
  flagged: z.boolean(),
  files: z.array(z.object({ name: z.string().refine(isSafeFileName, "not a plain file name"), size: z.number().int().min(0) })),
});
export type Clip = z.infer<typeof ClipSchema>;

const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/, "not base64");

/** The body of POST /sessions/:id/clips. */
export const NewClipSchema = z
  .object({
    type: z.enum(["snip", "markdown"]),
    origin: z.enum(CLIP_ORIGINS),
    name: z.string().min(1).max(200),
    sourcePC: z.string().min(1).max(128),
    pullOnly: z.boolean().optional(),
    files: z.array(z.object({ name: z.string(), size: z.number().int().min(0).optional(), data: base64.optional() })).min(1).max(SNIP_FILES.length),
  })
  .superRefine((c, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: "custom", message, path: ["files"] });
    const names = c.files.map((f) => f.name);
    if (names.some((n) => !isSafeFileName(n))) return bad("a file name has a folder part, '..' or a leading '.'");
    if (new Set(names).size !== names.length) return bad("a file is listed twice");
    if (c.type === "snip") {
      if (names.some((n) => !(SNIP_FILES as readonly string[]).includes(n))) return bad("a snip has only source.png, annotations.json and export.png");
      for (const r of SNIP_REQUIRED) if (!names.includes(r)) return bad(`a snip needs ${r}`);
    } else if (names.length !== 1 || !isMarkdownName(names[0])) return bad("a markdown clip is exactly one .md file");
    for (const f of c.files) {
      if (c.pullOnly) {
        if (f.data !== undefined) return bad("a pull-only clip carries no file data");
        if (f.size === undefined) return bad("a pull-only clip gives each file's size");
      } else if (f.data === undefined) return bad(`${f.name} has no data`);
    }
  });
export type NewClip = z.input<typeof NewClipSchema>;

/** What the host pushes for a stored clip. */
export type ClipEvent = { type: "clip-added"; clip: Clip };

/** Newest first (createdAt, then id). */
export const newestFirst = (a: Clip, b: Clip): number => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
