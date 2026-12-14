// Small display helpers for Home and the computer detail (H4).
import type { NodeStatus } from "@hoard/netting-api";

export type ChipState = "online" | "relayed" | "offline";

/** online + direct = online (gold), online + relayed = relayed (amber), anything not online = offline (grey). A
 *  cached copy is always offline: Netting cannot confirm it (TEST-CONTRACT H4, decided). */
export function chipState(n: Pick<NodeStatus, "online" | "path">, cached: boolean): ChipState {
  if (cached || !n.online) return "offline";
  return n.path === "relayed" ? "relayed" : "online";
}

export const STATE_LABEL: Record<ChipState, string> = { online: "Online", relayed: "Online, relayed", offline: "Offline" };

/** The locale clock, hours and minutes ("9:05" or "9:05 AM"), for "as of [time]". */
export function asOfTime(ms: number | null): string {
  return new Date(ms ?? Date.now()).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** When a file changed: the clock time today, else a short date ("Dec 3"; with the year when not this year). */
export function whenText(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** A short date and time for "last seen". */
export function lastSeenText(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "never";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Disk sizes in binary units with the usual short names (53687091200 bytes -> "50 GB"). */
export function diskSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let v = Math.max(0, bytes);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const text = v >= 100 || i === 0 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, "");
  return `${text} ${units[i]}`;
}

/** The extension shown before a recent file's name ("MD", "PNG"). */
export function extOf(name: string): string {
  const m = /\.([^.]{1,5})$/.exec(name);
  return m ? m[1].toUpperCase() : "FILE";
}
