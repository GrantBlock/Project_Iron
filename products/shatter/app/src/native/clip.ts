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
  "claude-app": "Claude",
  "chatgpt-app": "ChatGPT",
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

/** The body of POST /sessions/:id/clips. T5 adds the pinned copies: text (one .txt), image (one .png), file (one
 *  plain name), and `flagged` (a masked clip: refused with 422). */
export const NewClipSchema = z
  .object({
    type: z.enum(["snip", "markdown", "text", "image", "file"]),
    origin: z.enum(CLIP_ORIGINS),
    name: z.string().min(1).max(200),
    sourcePC: z.string().min(1).max(128),
    pullOnly: z.boolean().optional(),
    flagged: z.boolean().optional(),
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
    } else if (names.length !== 1) return bad(`a ${c.type} clip is exactly one file`);
    else if (c.type === "markdown" && !isMarkdownName(names[0])) return bad("a markdown clip is exactly one .md file");
    else if (c.type === "text" && !/\.txt$/i.test(names[0])) return bad("a text clip is exactly one .txt file");
    else if (c.type === "image" && !/\.png$/i.test(names[0])) return bad("an image clip is exactly one .png file");
    for (const f of c.files) {
      if (c.pullOnly) {
        if (f.data !== undefined) return bad("a pull-only clip carries no file data");
        if (f.size === undefined) return bad("a pull-only clip gives each file's size");
      } else if (f.data === undefined) return bad(`${f.name} has no data`);
    }
  });
export type NewClip = z.input<typeof NewClipSchema>;

/** What the host pushes for a stored clip (T5: and for an unpinned one). */
export type ClipEvent = { type: "clip-added"; clip: Clip } | { type: "clip-removed"; id: string; sessionId: string };

/** Newest first (createdAt, then id). */
export const newestFirst = (a: Clip, b: Clip): number => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

// T5: peer pull (improvement 11). The host relays a request to a Connected PC over its /events stream and waits for
// the PC's answer (POST /peer-replies/:requestId); PCs never open a port to each other (A, SPEC).

/** A PC name on /events?pc= and in the peer routes. */
export const PC_NAME = /^[A-Za-z0-9._-]{1,128}$/;
/** How long the host waits for a PC's answer to a list (A). */
export const PEER_TIMEOUT_MS = 2000;
/** How long the host waits for a pull: up to 100 MB read, base64-encoded and sent (A). */
export const PEER_PULL_TIMEOUT_MS = 60_000;

/** One of a PC's local clips as another PC sees it before pulling: no text, never a masked clip. */
export const ClipPreviewSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  sessionId: z.string().min(1).max(128),
  type: z.enum(["text", "markdown", "image", "file"]),
  origin: z.enum(CLIP_ORIGINS),
  name: z.string().min(1).max(200),
  preview: z.string().max(200),
  sourcePC: z.string().min(1).max(128),
  createdAt: iso,
  size: z.number().int().min(0),
  files: z.array(z.object({ name: z.string().refine(isSafeFileName, "not a plain file name"), size: z.number().int().min(0) })),
});
export type ClipPreview = z.infer<typeof ClipPreviewSchema>;

export type PeerRequest = { requestId: string; kind: "list"; sessionId: string } | { requestId: string; kind: "pull"; sessionId: string; clipId: string };
export const PeerRequestSchema: z.ZodType<PeerRequest> = z.union([
  z.object({ requestId: z.string().min(1).max(128), kind: z.literal("list"), sessionId: z.string().min(1).max(128) }),
  z.object({ requestId: z.string().min(1).max(128), kind: z.literal("pull"), sessionId: z.string().min(1).max(128), clipId: z.string().min(1).max(128) }),
]);

export const PeerReplySchema = z.union([
  z.object({ ok: z.literal(true), clips: z.array(ClipPreviewSchema) }),
  z.object({ ok: z.literal(true), clip: ClipPreviewSchema, text: z.string().nullable(), files: z.array(z.object({ name: z.string().refine(isSafeFileName, "not a plain file name"), data: base64 })) }),
  z.object({ ok: z.literal(false), status: z.union([z.literal(404), z.literal(413), z.literal(422)]) }),
]);
export type PeerReply = z.infer<typeof PeerReplySchema>;
/** A pulled clip as the host answers it (files in base64). */
export type PulledClipWire = { clip: ClipPreview; text: string | null; files: { name: string; data: string }[] };
