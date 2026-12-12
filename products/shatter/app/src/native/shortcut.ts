// T7: the source shortcut (SPEC.md "Data model": shortcuts.json per session), its zod schema and the pure helpers
// shared by the host (storage.ts), the renderer (the Shortcuts region, Resume, the health check) and the openers.
// No Node or Electron imports: the renderer imports this file too.
import { z } from "zod";
import { checkTarget, type TargetPlatform } from "./shortcuts/paths";

export const SHORTCUT_TYPES = ["web", "vnc", "claude-code", "folder", "app"] as const;
export type ShortcutType = (typeof SHORTCUT_TYPES)[number];
export const OPENS_IN = ["viewing-area", "vnc-embedded", "external"] as const;
export type OpensIn = (typeof OPENS_IN)[number];

/** The visible name of each type (the Type combobox and the list rows). */
export const SHORTCUT_TYPE_LABEL: Record<ShortcutType, string> = { web: "Web", vnc: "VNC", "claude-code": "Claude Code", folder: "Folder", app: "App" };

/** The longest label kept (A). */
export const MAX_LABEL = 80;
/** The longest target kept (A). */
export const MAX_TARGET = 2048;

/** Where each type opens: web in the viewing area, vnc in T8's embedded viewer, the rest outside the app. */
export function opensInFor(type: ShortcutType): OpensIn {
  return type === "web" ? "viewing-area" : type === "vnc" ? "vnc-embedded" : "external";
}

export const ShortcutSchema = z
  .object({
    id: z.string().min(1).max(128),
    label: z
      .string()
      .min(1)
      .max(MAX_LABEL)
      .refine((s) => s.trim().length > 0, "the label is empty"),
    type: z.enum(SHORTCUT_TYPES),
    target: z.string().min(1).max(MAX_TARGET),
    opensIn: z.enum(OPENS_IN),
    /** Review round 1 (A): the PC that created the shortcut or last changed its type or target (informational: the
     *  open prompt trusts only this PC's own record, shortcuts/trust.ts, since every PC holds the same password). */
    createdBy: z.string().min(1).max(128).optional(),
  })
  .strict()
  .refine((s) => s.opensIn === opensInFor(s.type), { message: "opensIn does not match the type", path: ["opensIn"] });
export type Shortcut = z.infer<typeof ShortcutSchema>;

export const ShortcutsSchema = z.array(ShortcutSchema);

/** What the Add / Edit shortcut dialog sends. */
export interface ShortcutInput {
  label: string;
  type: ShortcutType;
  target: string;
}

/** The platform this code runs on: Node's, else the browser's (the renderer of the desktop app), else linux. */
export function currentPlatform(): TargetPlatform {
  const p = (globalThis as { process?: { platform?: string } }).process?.platform;
  if (p === "win32" || p === "darwin" || p === "linux") return p;
  const ua = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? "";
  if (/Windows/i.test(ua)) return "win32";
  if (/Mac OS X|Macintosh/i.test(ua)) return "darwin";
  return "linux";
}

/** A checked shortcut; throws an Error naming the field ("label" or "target") on a bad value. */
export function buildShortcut(input: ShortcutInput, id: string, platform: string = currentPlatform()): Shortcut {
  const label = String(input?.label ?? "").trim();
  if (!label) throw new Error("The label is empty: give the shortcut a name.");
  if (label.length > MAX_LABEL) throw new Error(`The label is longer than ${MAX_LABEL} characters.`);
  const type = input?.type;
  if (!(SHORTCUT_TYPES as readonly string[]).includes(type)) throw new Error("The shortcut type is not one Shatter knows.");
  const p: TargetPlatform = platform === "win32" || platform === "darwin" ? platform : "linux";
  const checked = checkTarget(type, String(input?.target ?? ""), p);
  if (!checked.ok) throw new Error(`The target was refused: ${checked.reason}`);
  if (checked.target.length > MAX_TARGET) throw new Error(`The target is longer than ${MAX_TARGET} characters.`);
  return { id, label, type, target: checked.target, opensIn: opensInFor(type) };
}

/** The primary shortcut (Resume opens it): the first in the list (A); null for none. */
export function primaryShortcut(list: readonly Shortcut[]): Shortcut | null {
  return list.length ? list[0] : null;
}

/** The host part of a web or vnc target, lower case; null when there is none. */
export function targetHost(s: Pick<Shortcut, "type" | "target">): string | null {
  if (s.type === "web") {
    try {
      return new URL(s.target).hostname.toLowerCase().replace(/^\[|\]$/g, "") || null;
    } catch {
      return null;
    }
  }
  if (s.type === "vnc") return s.target.split(":")[0].toLowerCase() || null;
  return null;
}

export type ShortcutHealth = "online" | "offline" | "unknown";

/** Improvement 14: a web or vnc shortcut on a tailnet node is that node's online state; anything else is unknown. */
export function shortcutHealth(s: Shortcut, nodes: readonly { name: string; address: string; online: boolean }[]): ShortcutHealth {
  const host = targetHost(s);
  if (!host) return "unknown";
  const node = nodes.find((n) => n.name.toLowerCase() === host || n.address.toLowerCase() === host);
  return node ? (node.online ? "online" : "offline") : "unknown";
}

/** A new shortcut id. */
export const newShortcutId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return `sc-${c.randomUUID()}`;
  return `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};
