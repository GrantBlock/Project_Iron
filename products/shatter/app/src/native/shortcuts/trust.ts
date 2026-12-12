// T7 review round 1: shortcuts are shared through the host, and any PC with the access password can save a session's
// list, so a shortcut made elsewhere must never launch a program here without a question. Planner decision (A):
//   - each PC keeps its own record of the shortcuts it created or whose type or target it changed
//     (<userData>/shortcuts-trust.json: id → { type, target }); a peer cannot write it;
//   - an external open (folder, app, claude-code) of any other shortcut asks first in main (Open / Cancel, Cancel the
//     default; the prompt names the type and the full path); this PC's own shortcuts open directly. Resume is no
//     exception. Web and vnc never leave the app, so they never ask.
import type { Shortcut } from "../shortcut";
import { SHORTCUT_TYPE_LABEL } from "../shortcut";

export type TrustRecord = Record<string, { type: Shortcut["type"]; target: string }>;
export const TRUST_FILE = "shortcuts-trust.json";

const external = (s: Pick<Shortcut, "type">) => s.type === "folder" || s.type === "app" || s.type === "claude-code";

/** True when opening `s` must ask first: an external type whose id, type and target are not in this PC's record. */
export function needsConfirm(s: Shortcut, record: TrustRecord): boolean {
  if (!external(s)) return false;
  const r = Object.prototype.hasOwnProperty.call(record, s.id) ? record[s.id] : undefined;
  return !r || r.type !== s.type || r.target !== s.target;
}

/**
 * A save from this PC's window: every shortcut that is new or whose type or target changed is this PC's (createdBy =
 * this PC, added to the record); the others keep their earlier createdBy whatever the page sent, and their record entry
 * (or none). Ids of this session that left the list leave the record; other sessions' entries stay.
 */
export function stampSave(prev: readonly Shortcut[], next: readonly Shortcut[], pc: string, record: TrustRecord): { list: Shortcut[]; record: TrustRecord } {
  const out: TrustRecord = { ...record };
  for (const p of prev) if (!next.some((n) => n.id === p.id)) delete out[p.id];
  const list = next.map((n): Shortcut => {
    const p = prev.find((x) => x.id === n.id);
    const rest: Shortcut = { id: n.id, label: n.label, type: n.type, target: n.target, opensIn: n.opensIn };
    if (!p || p.type !== n.type || p.target !== n.target) {
      out[n.id] = { type: n.type, target: n.target };
      return { ...rest, createdBy: pc };
    }
    return p.createdBy ? { ...rest, createdBy: p.createdBy } : rest;
  });
  return { list, record: out };
}

/** The prompt main shows before an external open of a shortcut this PC did not create. */
export function confirmText(s: Pick<Shortcut, "label" | "type" | "target" | "createdBy">): { message: string; detail: string; buttons: ["Open", "Cancel"]; defaultId: 1; cancelId: 1 } {
  const kind = SHORTCUT_TYPE_LABEL[s.type];
  return {
    message: `Open "${s.label}"?`,
    detail: `This ${kind} shortcut was made on ${s.createdBy ? s.createdBy : "another PC"}, not on this PC. Only open it if you trust it.\n\n${kind}: ${s.target}`,
    buttons: ["Open", "Cancel"],
    defaultId: 1,
    cancelId: 1,
  };
}

export interface TrustStoreFs {
  existsSync(p: string): boolean;
  readFileSync(p: string, encoding: "utf8"): string;
  writeFileSync(p: string, data: string, encoding: "utf8"): void;
  mkdirSync(p: string, options: { recursive: true }): unknown;
}

/** <userData>/shortcuts-trust.json; a missing or bad file is an empty record (everything asks). */
export function createTrustStore(deps: { fs: TrustStoreFs; path: { join(...p: string[]): string }; userData: () => string }) {
  const file = () => deps.path.join(deps.userData(), TRUST_FILE);
  return {
    read(): TrustRecord {
      try {
        if (!deps.fs.existsSync(file())) return {};
        const v = JSON.parse(deps.fs.readFileSync(file(), "utf8")) as unknown;
        if (!v || typeof v !== "object" || Array.isArray(v)) return {};
        const out: TrustRecord = {};
        for (const [id, r] of Object.entries(v as Record<string, unknown>)) {
          const x = r as { type?: unknown; target?: unknown };
          if (typeof x?.type === "string" && typeof x?.target === "string") out[id] = { type: x.type as Shortcut["type"], target: x.target };
        }
        return out;
      } catch {
        return {};
      }
    },
    write(record: TrustRecord): void {
      deps.fs.mkdirSync(deps.userData(), { recursive: true });
      deps.fs.writeFileSync(file(), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    },
  };
}
