// SPDX-License-Identifier: AGPL-3.0-only
// T4: copy or move? Sides are Shared (Netting), this PC and another device (read only in Run 1, A).
// test/T4-CONTRACT.md sections 4 and 6.

export type Side = "pc" | "shared" | "device";
export interface TransferDecision {
  action: "copy" | "move" | "refuse";
  confirm: boolean;
  reason?: "read-only";
}

const SHARED_PREFIX = "netting://shared/";
const DEVICE_PATH = /^([^:/\\\s]+):\/(?!\/)(.*)$/;

/** Which side a path shown in the address bar is on, or null. */
export function sideOf(shownPath: string, thisPc: string): Side | null {
  if (shownPath === "netting://shared" || shownPath.startsWith(SHARED_PREFIX)) return "shared";
  const m = DEVICE_PATH.exec(shownPath);
  if (!m) return null;
  return m[1] === thisPc ? "pc" : "device";
}

const REFUSED: TransferDecision = { action: "refuse", confirm: false, reason: "read-only" };

/** A drag: across pc/shared copies (Shift moves and asks), within one side moves, a device is a read-only source. */
export function decideDrag(input: { source: Side; target: Side; shift: boolean }): TransferDecision {
  const { source, target, shift } = input;
  if (target === "device") return { ...REFUSED };
  if (source === "device") return shift ? { ...REFUSED } : { action: "copy", confirm: false };
  if (source === target) return { action: "move", confirm: false };
  return shift ? { action: "move", confirm: true } : { action: "copy", confirm: false };
}

/** The toolbar: Copy+Paste copies everywhere, Cut+Paste moves (asks across), a device is a Copy source only. */
export function decidePaste(input: { source: Side; target: Side; cut: boolean }): TransferDecision {
  const { source, target, cut } = input;
  if (target === "device") return { ...REFUSED };
  if (source === "device") return cut ? { ...REFUSED } : { action: "copy", confirm: false };
  if (!cut) return { action: "copy", confirm: false };
  return { action: "move", confirm: source !== target };
}

/** J8 applies to what goes into Shared from outside it. */
export function warnsKeyFiles(source: Side, target: Side): boolean {
  return target === "shared" && source !== "shared";
}

function parentOf(path: string): string {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const cut = trimmed.lastIndexOf("/");
  return cut >= 0 ? trimmed.slice(0, cut) : trimmed;
}

function stripSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") && !path.endsWith(":/") ? path.slice(0, -1) : path;
}

/** A same-side drop that would do nothing (`same-folder`) or cannot work (`into-itself`). */
export function dropCheck(items: readonly { path: string; kind: "file" | "folder" }[], targetFolder: string): "ok" | "same-folder" | "into-itself" {
  const target = stripSlash(targetFolder);
  for (const item of items) {
    if (item.kind !== "folder") continue;
    const p = stripSlash(item.path);
    if (target === p || target.startsWith(p.endsWith("/") ? p : `${p}/`)) return "into-itself";
  }
  const norm = (s: string) => (s.endsWith("/") ? s.slice(0, -1) : s);
  if (items.every((item) => norm(parentOf(item.path)) === norm(target))) return "same-folder";
  return "ok";
}
