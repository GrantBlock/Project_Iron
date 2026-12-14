// SPDX-License-Identifier: AGPL-3.0-only
// T8: the per-PC offline write queue (<userData>/queue/, ISSUES 7). One JSON file per QueuedWrite, `<dir>/<id>.json`,
// written durably (temp name, fsync, rename, fsync of the folder) before `add` resolves. Ids are monotonic ULIDs, so
// the file names sort in the order the notes were first queued. A torn, foreign or temp file is skipped, never thrown
// on and never deleted (test/T8-CONTRACT.md "src/sync/queue.ts").
import { join } from "node:path";
import { monotonicFactory } from "ulid";
import { queuedWrite, type QueuedWrite } from "./types";

export interface WriteQueue {
  add(input: { path: string; baseRev: string; body: string }): Promise<QueuedWrite>;
  list(): Promise<QueuedWrite[]>;
  get(path: string): Promise<QueuedWrite | null>;
  remove(id: string): Promise<void>;
  bumpAttempts(id: string): Promise<void>;
  /** The body of the entry queued for `path` becomes `body` (its baseRev stays); null when there is none (nothing is added). */
  replaceBody(path: string, body: string): Promise<QueuedWrite | null>;
  /**
   * After the host took `sentBody` for entry `id` (review r1 must-fix 1): the entry is removed only if its body is still
   * `sentBody`. If a newer body replaced it meanwhile, it stays queued; with `rebaseTo` its baseRev becomes that revision
   * (the one the host accepted). One step of the queue's own order, so no `add` can fall between the check and the change.
   */
  settle(id: string, sentBody: string, rebaseTo?: string): Promise<"removed" | "kept" | "gone">;
}

const ENTRY = /^([0-9A-Za-z_-]+)\.json$/;

export function createQueue(deps: { fs: typeof import("node:fs"); dir: string; now?: () => Date; makeId?: () => string }): WriteQueue {
  const { fs, dir } = deps;
  const now = deps.now ?? (() => new Date());
  const ulid = monotonicFactory();
  const makeId = deps.makeId ?? (() => ulid());
  // One change at a time: an add for a path already queued reads, then rewrites its entry.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => T): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const fsyncDir = () => {
    try {
      const fd = fs.openSync(dir, "r");
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      /* not every platform can fsync a folder (Windows): the rename is still atomic */
    }
  };
  const writeEntry = (w: QueuedWrite) => {
    fs.mkdirSync(dir, { recursive: true });
    const file = join(dir, `${w.id}.json`);
    const tmp = `${file}.tmp`;
    const fd = fs.openSync(tmp, "w");
    try {
      fs.writeFileSync(fd, JSON.stringify(w));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    fsyncDir();
  };
  const readAll = (): QueuedWrite[] => {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return [];
    }
    const out: QueuedWrite[] = [];
    for (const name of names.sort()) {
      const m = ENTRY.exec(name);
      if (!m) continue;
      try {
        const r = queuedWrite.safeParse(JSON.parse(fs.readFileSync(join(dir, name), "utf8")));
        if (r.success && r.data.id === m[1]) out.push(r.data);
      } catch {
        /* torn or foreign: skipped */
      }
    }
    return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  };

  const unlink = (id: string) => {
    if (!/^[0-9A-Za-z_-]+$/.test(id)) return;
    try {
      fs.unlinkSync(join(dir, `${id}.json`));
      fsyncDir();
    } catch {
      /* already gone */
    }
  };

  return {
    add: (input) =>
      serial(() => {
        const old = readAll().find((w) => w.path === input.path);
        const w: QueuedWrite = old ? { ...old, body: input.body } : { id: makeId(), path: input.path, baseRev: input.baseRev, body: input.body, queuedAt: now().toISOString(), attempts: 0 };
        writeEntry(w);
        return w;
      }),
    list: () => serial(() => readAll()),
    get: (path) => serial(() => readAll().find((w) => w.path === path) ?? null),
    remove: (id) => serial(() => unlink(id)),
    replaceBody: (path, body) =>
      serial(() => {
        const old = readAll().find((w) => w.path === path);
        if (!old) return null;
        const w = { ...old, body };
        writeEntry(w);
        return w;
      }),
    settle: (id, sentBody, rebaseTo) =>
      serial(() => {
        const w = readAll().find((x) => x.id === id);
        if (!w) return "gone" as const;
        if (w.body === sentBody) {
          unlink(id);
          return "removed" as const;
        }
        if (rebaseTo !== undefined && w.baseRev !== rebaseTo) writeEntry({ ...w, baseRev: rebaseTo });
        return "kept" as const;
      }),
    bumpAttempts: (id) =>
      serial(() => {
        const w = readAll().find((x) => x.id === id);
        if (w) writeEntry({ ...w, attempts: w.attempts + 1 });
      }),
  };
}
