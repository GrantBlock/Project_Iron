// T6: a session summary (D8, D22, D27; SPEC "Data model"). Stored on the host as
// <save>/<slug>/summaries/<YYYY-MM-DD>-<n>.md (the Markdown body, exactly) with its metadata beside it in
// <YYYY-MM-DD>-<n>.json (A). No Node or Electron imports: shared with the renderer.
import { z } from "zod";

export const SUMMARY_SOURCES = ["hook", "pasted", "grant"] as const;
export type SummarySource = (typeof SUMMARY_SOURCES)[number];

/** The source as the Summaries list shows it. */
export const SUMMARY_SOURCE_LABEL: Record<SummarySource, string> = { hook: "Hook", pasted: "Pasted", grant: "Grant" };

/** The largest summary body (UTF-8 bytes). */
export const MAX_SUMMARY_BYTES = 1024 * 1024;

const iso = z.string().refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s)), "not an ISO 8601 time");

export const SummarySchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  sessionId: z.string().min(1).max(128),
  name: z.string().min(1).max(200),
  source: z.enum(SUMMARY_SOURCES),
  requestedAt: iso,
  savedAt: iso,
  savedTo: z.string().regex(/^summaries\/[A-Za-z0-9_-]+\.md$/),
  size: z.number().int().min(0),
});
export type Summary = z.infer<typeof SummarySchema>;

const utf8Size = (s: string) => new TextEncoder().encode(s).length;

export const NewSummarySchema = z.object({
  body: z
    .string()
    .refine((s) => s.trim().length > 0, "the summary is empty")
    .refine((s) => utf8Size(s) <= MAX_SUMMARY_BYTES, "the summary is larger than 1 MB"),
  source: z.enum(SUMMARY_SOURCES),
  requestedAt: iso.optional(),
});
export type NewSummary = z.input<typeof NewSummarySchema>;

export type SummaryEvent = { type: "summary-added"; summary: Summary };

/** The local date as YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Oldest first (savedAt, then the name's number). */
export const oldestFirst = (a: Summary, b: Summary): number => Date.parse(a.savedAt) - Date.parse(b.savedAt) || a.name.localeCompare(b.name, "en", { numeric: true });

/** Draft (not yet approved by Grant): the Summary request text used until Grant sets his wording in Settings. */
export const DRAFT_SUMMARY_REQUEST =
  "Please summarise this session in Markdown for my records: what we set out to do, what was decided (with the numbers), what changed in the files, and the open questions and next steps. Use short headings and bullet points.";
