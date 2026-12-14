// SPDX-License-Identifier: AGPL-3.0-only
// Invented notes and helpers for the T8 tests (Lydia): sync, offline queue, conflict window. Node side only. Contract: test/T8-CONTRACT.md.
// Every Shared note has a full front matter (id, created, updated), so a save changes only `updated`, never `id` / `created`. No real names,
// hosts or addresses: the host is the fake Netting server on loopback, the PCs are `pc-1`, `pc-2`, `pc-3` (ISSUES 2).
import { bodyOf, frontMatterOf } from "./t5-fixtures";

export { bodyOf, frontMatterOf };

export const SHARED = { id: "lib-shared", name: "Plant" };
/** The host path of the Shared library on the fake Netting server. */
export const SHARED_ROOT = "Shared/Plant";
export const PC1 = "pc-1";
export const PC2 = "pc-2";
export const PC3 = "pc-3";

/** Library-relative path -> host path. */
export const hostPath = (rel: string): string => `${SHARED_ROOT}/${rel}`;

export const CREATED = "2026-12-01T09:00:00.000Z";
export const UPDATED = "2026-12-10T09:00:00.000Z";
/** Another PC's `updated` stamp, later than any save a test makes (so "the later `updated` wins" is the same on every day and hour). */
export const UPDATED_PC2 = "2099-12-31T23:59:59.000Z";

export const fm = (id: string, updated = UPDATED): string => `---\nid: ${id}\ncreated: ${CREATED}\nupdated: ${updated}\n---\n`;

/** One paragraph per line (blank lines between), so a click and `End` reach the end of exactly one source line. */
export const CONVEYOR_BODY = [
  "# Conveyor retrofit",
  "",
  "Pull nameplate data from the Line 3 drive.",
  "",
  "Order UHMW wear strip, 30 ft.",
  "",
  "Book the install window.",
  "",
  "Target speed 38 ft/min at the infeed.",
  "",
  "Reset the side guide to 11-1/4 in.",
  "",
].join("\n");
export const PUMP_BODY = ["# Pump skid notes", "", "Guide gap is 11-1/4 inch.", "", "Panel B, 24 V.", ""].join("\n");
export const GUIDES_BODY = ["# Line 3 guides", "", "Gap 11-1/4 inch at the infeed.", ""].join("\n");

export const CONVEYOR = fm("01JF3Z8K6Q2W9X7V4T0RMB5N2A") + CONVEYOR_BODY;
export const PUMP = fm("01JF3Z8K6Q2W9X7V4T0RMB5N2B") + PUMP_BODY;
export const GUIDES = fm("01JF3Z8K6Q2W9X7V4T0RMB5N2C") + GUIDES_BODY;

/** Library-relative path -> text, seeded on the host. */
export const sharedFiles = (): Record<string, string> => ({
  "Conveyor retrofit.md": CONVEYOR,
  "Pump skid notes.md": PUMP,
  "Line 3 guides.md": GUIDES,
});

/** The text of `text` with the first line that contains `needle` replaced by `line` (a save by another PC also moves `updated`). */
export function withLine(text: string, needle: string, line: string, updated?: string): string {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`no line with ${needle}`);
  lines[i] = line;
  const out = lines.join("\n");
  return updated ? out.replace(/^updated: .*$/m, `updated: ${updated}`) : out;
}

/** The text that the app's front-matter rule (T8 contract, "updated") gives for a merge of two saves: the later `updated`. */
export const laterUpdated = (a: string, b: string): string => (a > b ? a : b);

/** `YYYY-MM-DD` (UTC, as the store's trash date) of now and of one day earlier: a test that crosses midnight accepts either. */
export const todayCandidates = (): string[] => {
  const d = new Date();
  return [d.toISOString().slice(0, 10), new Date(d.getTime() - 86_400_000).toISOString().slice(0, 10)];
};

/** `Note (copy from pc-1 2026-12-14).md` for a note `Note.md` in `folder` ("" = root). The device name has no brackets (A, T8 contract). */
export const copyNameRe = (stem: string, pc: string, folder = ""): RegExp => {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${folder ? esc(folder) + "/" : ""}${esc(stem)} \\(copy from ${esc(pc)} \\d{4}-\\d{2}-\\d{2}\\)\\.md$`);
};

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
export const dec = (b: Uint8Array | null | undefined): string => (b ? new TextDecoder().decode(b) : "");

/** Poll `fn` until it returns a truthy value (or throws nothing and returns it); real timers, no fixed sleeps. */
export async function until<T>(fn: () => T | Promise<T>, what: string, timeoutMs = 8000, everyMs = 25): Promise<NonNullable<T>> {
  const end = Date.now() + timeoutMs;
  let last: unknown;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v as NonNullable<T>;
    } catch (e) {
      last = e;
    }
    if (Date.now() > end) throw new Error(`timed out after ${timeoutMs} ms waiting for: ${what}${last ? ` (last error: ${String(last)})` : ""}`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The conflict window's data (browser e2e and reference specs): modelled on design screen 7 (Conflict.dc.html): pc-1's offline edits and
// pc-2's save of the same note, with changes that do not overlap and one that does (the target speed).
// ---------------------------------------------------------------------------------------------------------------------
const WL = (...l: string[]) => l.join("\n") + "\n";
export const WIN_PATH = "Projects/Conveyor retrofit.md";
export const WIN_BASE = WL("## Tasks", "- [x] Pull nameplate data from the Line 3 drive", "- [ ] Order UHMW wear strip, 30 ft", "- [ ] Book install window", "", "## Scope", "Target speed 40 ft/min at the infeed");
export const WIN_MINE = WL("## Tasks", "- [x] Pull nameplate data from the Line 3 drive", "- [ ] Confirm drive frame size with the vendor, due Dec 18", "- [ ] Order UHMW wear strip, 30 ft", "- [ ] Book install window", "", "## Scope", "Target speed 42 ft/min at the infeed");
export const WIN_THEIRS = WL("## Tasks", "- [x] Pull nameplate data from the Line 3 drive", "- [ ] Order UHMW wear strip, 30 ft", "- [ ] Book install window", "- [ ] Reset side guide to 11-1/4 in (from jam review)", "", "## Scope", "Target speed 38 ft/min at the infeed");
const winMerged = (target: string[]) =>
  WL("## Tasks", "- [x] Pull nameplate data from the Line 3 drive", "- [ ] Confirm drive frame size with the vendor, due Dec 18", "- [ ] Order UHMW wear strip, 30 ft", "- [ ] Book install window", "- [ ] Reset side guide to 11-1/4 in (from jam review)", "", "## Scope", ...target);
export const WIN_MERGED_MINE = winMerged(["Target speed 42 ft/min at the infeed"]);
export const WIN_MERGED_THEIRS = winMerged(["Target speed 38 ft/min at the infeed"]);
export const WIN_MERGED_BOTH = winMerged(["Target speed 42 ft/min at the infeed", "Target speed 38 ft/min at the infeed"]);

/** What `platform.sync.conflict` gives the window (the contract's ConflictRequest). */
export const WIN_REQUEST = {
  library: SHARED.id,
  libraryName: SHARED.name,
  path: WIN_PATH,
  mine: WIN_MINE,
  theirs: WIN_THEIRS,
  base: WIN_BASE,
  baseRev: "r41",
  theirsRev: "r42",
  theirsPC: PC2,
  thisPC: PC1,
  suggestedCopyPath: "Projects/Conveyor retrofit (copy from pc-1 2026-12-14).md",
};
