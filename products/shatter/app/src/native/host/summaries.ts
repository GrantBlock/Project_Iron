// T6: session summaries on the Shatter host (D8, D22, D27), in the session's folder:
//   <save>/<slug>/summaries/<YYYY-MM-DD>-<n>.md    the Markdown body, exactly (UTF-8)
//   <save>/<slug>/summaries/<YYYY-MM-DD>-<n>.json  the Summary (zod-checked) (A)
// <YYYY-MM-DD> is the host's local date, <n> the next free number that day. A body the safety filter flags is refused
// (422): nothing is written. `fs` and `path` are passed in.
import type nodePath from "node:path";
import { check, newId } from "../session";
import { classify } from "../safety";
import { NewSummarySchema, SummarySchema, localDate, oldestFirst, type Summary } from "../summary";
import { zodMessage } from "../session";
import { resolveInsideWith, type SessionStorage } from "./storage";

export interface SummariesFs {
  existsSync(p: string): boolean;
  readFileSync(p: string, encoding: "utf8"): string;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  renameSync(from: string, to: string): void;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  readdirSync(p: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean; isFile(): boolean }[];
}

/** A refused summary: 400 (bad fields) or 422 (the safety filter flagged it). */
export class SummaryError extends Error {
  constructor(
    readonly status: 400 | 422,
    message: string,
  ) {
    super(message);
    this.name = "SummaryError";
  }
}

export interface SummaryStore {
  /** Store a new summary; null when there is no such session. Throws SummaryError when refused. */
  add(sessionId: string, input: unknown, now?: number): Summary | null;
  /** Oldest first; null when there is no such session. */
  list(sessionId: string): Summary[] | null;
  /** The Markdown body, or null (no session or summary). */
  body(sessionId: string, summaryId: string): string | null;
}

export const SUMMARIES_FOLDER = "summaries";
const ID = /^[A-Za-z0-9_-]{1,128}$/;

export function createSummaryStore(deps: { fs: SummariesFs; path: Pick<typeof nodePath, "resolve" | "relative" | "isAbsolute" | "join" | "sep">; storage: SessionStorage }): SummaryStore {
  const { fs, path, storage } = deps;
  const dirOf = (sessionId: string): string | null => {
    const dir = typeof sessionId === "string" ? storage.dirOf(sessionId) : null;
    return dir ? path.join(dir, SUMMARIES_FOLDER) : null;
  };
  const inside = (dir: string, name: string) => resolveInsideWith(path, dir, name);
  const readAll = (dir: string, sessionId: string): Summary[] => {
    if (!fs.existsSync(dir)) return [];
    const out: Summary[] = [];
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!d.isFile() || !d.name.endsWith(".json")) continue;
      try {
        const s = check(SummarySchema, JSON.parse(fs.readFileSync(inside(dir, d.name), "utf8")), d.name);
        if (s.sessionId === sessionId && fs.existsSync(inside(dir, `${s.name}.md`))) out.push(s);
      } catch {
        /* an unreadable metadata file is skipped */
      }
    }
    return out.sort(oldestFirst);
  };

  return {
    add(sessionId, input, now = Date.now()) {
      const dir = dirOf(sessionId);
      if (!dir) return null;
      const r = NewSummarySchema.safeParse(input);
      if (!r.success) throw new SummaryError(400, zodMessage("The summary", r.error));
      const verdict = classify(r.data.body);
      if (verdict.flagged) throw new SummaryError(422, `The summary looks like it holds a secret (${verdict.reasons.join(", ")}), so Shatter did not save it.`);
      fs.mkdirSync(dir, { recursive: true });
      const day = localDate(new Date(now));
      let n = 1;
      while (fs.existsSync(inside(dir, `${day}-${n}.md`)) || fs.existsSync(inside(dir, `${day}-${n}.json`))) n += 1;
      const name = `${day}-${n}`;
      const savedAt = new Date(now).toISOString();
      const summary: Summary = check(
        SummarySchema,
        {
          id: newId().replace(/[^A-Za-z0-9_-]/g, ""),
          sessionId,
          name,
          source: r.data.source,
          requestedAt: r.data.requestedAt ?? savedAt,
          savedAt,
          savedTo: `${SUMMARIES_FOLDER}/${name}.md`,
          size: new TextEncoder().encode(r.data.body).length,
        },
        "The new summary",
      );
      // The body first, then the metadata (each a temp file then a rename): a listed summary always has its body.
      const md = inside(dir, `${name}.md`);
      fs.writeFileSync(`${md}.tmp`, r.data.body, "utf8");
      fs.renameSync(`${md}.tmp`, md);
      const json = inside(dir, `${name}.json`);
      fs.writeFileSync(`${json}.tmp`, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
      fs.renameSync(`${json}.tmp`, json);
      return summary;
    },
    list(sessionId) {
      const dir = dirOf(sessionId);
      return dir ? readAll(dir, sessionId) : null;
    },
    body(sessionId, summaryId) {
      const dir = dirOf(sessionId);
      if (!dir || !ID.test(summaryId)) return null;
      const s = readAll(dir, sessionId).find((x) => x.id === summaryId);
      return s ? fs.readFileSync(inside(dir, `${s.name}.md`), "utf8") : null;
    },
  };
}
