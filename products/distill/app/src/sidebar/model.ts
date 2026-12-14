// SPDX-License-Identifier: AGPL-3.0-only
// Pure helpers of the left sidebar (T4, test/T4-CONTRACT.md "Behaviour" 9): keys, item order, the Recent list and the
// per-device memory. No DOM, no React.

import type { LibraryView } from "../platform/types";

/** "<what>: <library> is not reachable (<why>)." The sidebar's notices, and T7's search for an unreachable library's note. */
export function unreachableText(l: Pick<LibraryView, "name" | "status">, what: string): string {
  const why = l.status === "offline" ? "the Netting host is offline" : l.status === "unauthorized" ? "sign in again to the Netting host" : l.status === "no-host" ? "there is no Netting host" : "it cannot be reached";
  return `${what}: ${l.name} is not reachable (${why}).`;
}

/** At most this many notes in Recent (A, ticket T4 step 6). */
export const RECENT_MAX = 20;

/** `<libraryId>:<path>`; ":" cannot be in a file name Distill opens, so the key is unambiguous. A library root is `<id>:`. */
export const sidebarKey = (library: string, path: string): string => `${library}:${path}`;

export function splitSidebarKey(key: string): { library: string; path: string } {
  const i = key.indexOf(":");
  return i < 0 ? { library: key, path: "" } : { library: key.slice(0, i), path: key.slice(i + 1) };
}

/** Folders first, then notes; each by name ignoring case (A), ties by the exact name. */
export function compareItems(a: { name: string; kind: "file" | "dir" }, b: { name: string; kind: "file" | "dir" }): number {
  if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
  const x = a.name.toLowerCase();
  const y = b.name.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/** A new list with `key` first, no repeat, at most RECENT_MAX long. */
export const pushRecent = (list: readonly string[], key: string): string[] => [key, ...list.filter((k) => k !== key)].slice(0, RECENT_MAX);

/** The file name of a note without `.md`: "Projects/Pump skid notes.md" -> "Pump skid notes". */
export const noteStem = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
export const baseNameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const dirOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const joinPath = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name);

/** Every key a path change carries along: the key itself and, for a folder, the keys under it. */
export function rekey(key: string, from: string, to: string): string {
  if (key === from) return to;
  if (key.startsWith(from + "/")) return to + key.slice(from.length);
  return key;
}

/** What the sidebar remembers per device (localStorage of the page, like T1's `distill.theme`). */
export interface SidebarMemory {
  expanded: string[];
  /** Keys the user collapsed or that were never opened are simply absent from `expanded`. */
  recent: string[];
  pinned: string[];
  selected: string | null;
  /** Libraries whose root this device has listed once (their top-level folders were opened then, A). */
  seen: string[];
  /** Libraries this device has shown once (their root was opened then). */
  known: string[];
}

export const MEMORY_KEY = "distill.sidebar";

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The saved memory, or null when there is none (a device's first view) or it cannot be read. */
export function loadMemory(storage: Pick<Storage, "getItem"> | null): SidebarMemory | null {
  try {
    const raw = storage?.getItem(MEMORY_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== "object") return null;
    return {
      expanded: strings(o.expanded),
      recent: strings(o.recent).slice(0, RECENT_MAX),
      pinned: strings(o.pinned),
      selected: typeof o.selected === "string" ? o.selected : null,
      seen: strings(o.seen),
      known: strings(o.known),
    };
  } catch {
    return null;
  }
}

export function saveMemory(storage: Pick<Storage, "setItem"> | null, m: SidebarMemory): void {
  try {
    storage?.setItem(MEMORY_KEY, JSON.stringify(m));
  } catch {
    /* private mode or full: the sidebar still works for this session */
  }
}
