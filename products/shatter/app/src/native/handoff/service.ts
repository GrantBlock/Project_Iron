// T6: the Claude Code hand-off in the main process: the inbox router over `<home>/Shatter/inbox` (summaries to the
// host's summaries, clips to the host's communal clips, origin Claude Code (A)) and the local-only port 127.0.0.1:3601
// the `shatter` command asks for `sessions` (and later `open-port`, T9). Node pieces are passed in.
import type { NewClip } from "../clip";
import { isSafeFileName } from "../clip";
import { toBase64 } from "../clipboard/types";
import { createInboxRouter, type InboxFs, type InboxItem, type InboxRouter, type UnsortedItem } from "../inbox/index";
import { LOCAL_PORT, createLocalServer, type LocalServer } from "../local/index";
import type { ClipsApi, SessionsApi, SummariesApi } from "../runtime";
import { findClaudeCodeFolders, type ClaudeCodeFoldersDeps } from "./claudeCode";

/** An Unsorted inbox file as the window shows it (reference/HOOK.md, T6): its file name in unsorted/. */
export type UnsortedRow = { name: string; kind: "summary" | "clip"; session: string | null };

export interface HandoffServiceDeps {
  fs: InboxFs & ClaudeCodeFoldersDeps["fs"];
  path: Parameters<typeof createInboxRouter>[0]["path"] & { join(...p: string[]): string; basename(p: string): string };
  http: Parameters<typeof createLocalServer>[0]["http"];
  home: () => string;
  sessions: Pick<SessionsApi, "list">;
  clips: Pick<ClipsApi, "add">;
  summaries: Pick<SummariesApi, "add">;
  sourcePC: () => string;
  /** The inbox folder (default <home>/Shatter/inbox). */
  inbox?: string;
  /** The local port (default 3601). */
  localPort?: number;
  onUnsorted?: (rows: UnsortedRow[]) => void;
  onFlagged?: (f: { name: string; reasons: string[] }) => void;
  onError?: (e: unknown) => void;
}

export interface HandoffService {
  start(): Promise<void>;
  stop(): Promise<void>;
  setActive(sessionId: string | null): void;
  unsorted(): UnsortedRow[];
  claudeCodeFolders(): string[];
  readonly inbox: string;
}

/** What the host gets for an inbox clip. */
export function inboxClip(item: Extract<InboxItem, { kind: "clip" }>, sourcePC: string): NewClip {
  const name = isSafeFileName(item.name) ? item.name : item.type === "markdown" ? "clip.md" : item.type === "image" ? "clip.png" : "clip";
  return { type: item.type, origin: "claude-code", name, sourcePC, files: [{ name, data: toBase64(item.data) }] };
}

export function createHandoffService(deps: HandoffServiceDeps): HandoffService {
  const inbox = deps.inbox ?? deps.path.join(deps.home(), "Shatter", "inbox");
  let active: string | null = null;
  let router: InboxRouter | null = null;
  let local: LocalServer | null = null;
  const rows = (list: UnsortedItem[]): UnsortedRow[] => list.map((u) => ({ name: deps.path.basename(u.file), kind: u.kind, session: u.session }));
  const unsorted = () => (router ? rows(router.unsorted()) : []);

  return {
    inbox,
    async start() {
      router = createInboxRouter({
        fs: deps.fs,
        path: deps.path,
        inbox,
        sessions: async () => (await deps.sessions.list()).map((s) => ({ id: s.id, name: s.name, slug: s.slug })),
        activeSession: () => active,
        deliver: async (item) => {
          try {
            if (item.kind === "summary") await deps.summaries.add(item.sessionId, { body: item.body, source: item.source });
            else await deps.clips.add(item.sessionId, inboxClip(item, deps.sourcePC()));
          } catch (e) {
            deps.onError?.(e);
            throw e;
          }
        },
        onUnsorted: () => deps.onUnsorted?.(unsorted()),
        onFlagged: (f) => deps.onFlagged?.({ name: f.name, reasons: f.reasons }),
      });
      try {
        router.start();
      } catch (e) {
        deps.onError?.(e);
      }
      const srv = createLocalServer({ http: deps.http, sessions: async () => (await deps.sessions.list()).map((s) => ({ id: s.id, name: s.name, slug: s.slug, state: s.state })) });
      try {
        await srv.listen(deps.localPort ?? LOCAL_PORT);
        local = srv;
      } catch (e) {
        deps.onError?.(new Error(`The shatter command's local port ${deps.localPort ?? LOCAL_PORT} is in use (${e instanceof Error ? e.message : String(e)}); \`shatter sessions\` will not reach this app.`));
      }
    },
    async stop() {
      router?.stop();
      router = null;
      const l = local;
      local = null;
      if (l) await l.close();
    },
    setActive(sessionId) {
      active = typeof sessionId === "string" && sessionId ? sessionId : null;
    },
    unsorted,
    claudeCodeFolders: () => findClaudeCodeFolders({ fs: deps.fs, path: deps.path, home: deps.home }),
  };
}
