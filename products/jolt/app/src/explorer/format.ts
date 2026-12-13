// SPDX-License-Identifier: AGPL-3.0-only
// T3: how the explorer writes an item's cells (README "Prototype layout": Name, Date modified, Type, Size, From, Status).
import type { Device, Item, SourceApp } from "../contract";
import { APP_LABELS } from "../contract/appLabels";

export { APP_LABELS };
import { extensionOf } from "./merge";

export const appLabel = (app: string): string => APP_LABELS[app as SourceApp] ?? "Other app";

/** Device id -> device name (pc-1), from /v1/devices. */
export type DeviceNames = ReadonlyMap<string, string>;

export const deviceNames = (devices: readonly Device[]): DeviceNames => new Map(devices.map((d) => [d.id, d.name]));

/** "<pc> · <app>": the device's name (never its id once the device list is known). */
export const fromLabel = (deviceName: string, app: string): string => `${deviceName} · ${appLabel(app)}`;

export const itemFrom = (item: Pick<Item, "sourceDevice" | "sourceApp">, names: DeviceNames): string => fromLabel(names.get(item.sourceDevice) ?? item.sourceDevice, item.sourceApp);

const TYPE_NAMES: Record<string, string> = {
  md: "Markdown file",
  markdown: "Markdown file",
  txt: "Text file",
  json: "JSON file",
  csv: "CSV file",
  png: "PNG image",
  jpg: "JPEG image",
  jpeg: "JPEG image",
  gif: "GIF image",
  webp: "WebP image",
  svg: "SVG image",
  pdf: "PDF document",
  zip: "ZIP archive",
  jolt: "Jolt file",
};

export function typeLabel(item: Pick<Item, "kind" | "name">): string {
  if (item.kind === "folder") return "File folder";
  const ext = extensionOf(item.name);
  return TYPE_NAMES[ext] ?? (ext ? `${ext.toUpperCase()} file` : "File");
}

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function dateText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** README Status: Shared items are on Netting (T4 adds Local · PC and "on this PC"). */
export const statusText = (item: Pick<Item, "scope">): string => (item.scope === "shared" ? "Shared · on Netting" : "Local · this PC");

export type FileKind = "text" | "image" | "other";

const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];
const TEXT_EXT = ["md", "markdown", "txt", "json", "csv", "log", "yml", "yaml", "xml", "html", "css", "js", "ts", "ini", "toml"];

export function fileKind(name: string): FileKind {
  const ext = extensionOf(name);
  if (IMAGE_EXT.includes(ext)) return "image";
  if (TEXT_EXT.includes(ext)) return "text";
  return "other";
}

/** Save as a copy: `note.md` -> `note (pc-1).md`, `name` -> `name (pc-1)`; then `(pc-1 2)`, `(pc-1 3)`… while taken (A). */
export function copyName(name: string, pc: string, taken: (candidate: string) => boolean): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 1; n < 10_000; n++) {
    const candidate = `${stem} (${pc}${n === 1 ? "" : ` ${n}`})${ext}`;
    if (!taken(candidate)) return candidate;
  }
  return `${stem} (${pc} ${Date.now()})${ext}`;
}

/** Folders first, then files; each group by `key` in `dir` (1 up, -1 down). */
export type SortKey = "name" | "modified" | "type" | "size" | "from" | "status";

export function sortItems(items: readonly Item[], key: SortKey, dir: 1 | -1, names: DeviceNames): Item[] {
  const val = (i: Item): string | number => {
    switch (key) {
      case "modified":
        return Date.parse(i.modifiedAt) || 0;
      case "type":
        return typeLabel(i);
      case "size":
        return i.size;
      case "from":
        return itemFrom(i, names);
      case "status":
        return statusText(i);
      default:
        return i.name;
    }
  };
  return [...items].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    const va = val(a);
    const vb = val(b);
    const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
    return (c || a.name.localeCompare(b.name)) * dir;
  });
}
