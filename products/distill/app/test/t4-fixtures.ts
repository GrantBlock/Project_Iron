// SPDX-License-Identifier: AGPL-3.0-only
// Invented libraries and notes for the T4 tests (Lydia). Shared by e2e/t4-sidebar.spec.ts, e2e-electron/t4-sidebar.spec.ts and
// reference/specs/t4-sidebar.spec.ts. Node side only. Contract: test/T4-CONTRACT.md. No real names, hosts or addresses.
import { PNG_BLUE, PNG_RED } from "./t5-fixtures";
import type { HostMode, T4Seed } from "./t4-fake-bridge";

export { PNG_BLUE, PNG_RED };

export const LOCAL = { id: "lib-local", name: "Plant Notes" };
export const SHOP = { id: "lib-shop", name: "Shop notes" };
export const SHARED = { id: "lib-shared", name: "Plant" };
/** The host path of the Shared library on the fake Netting server (Electron e2e). */
export const SHARED_ROOT = "Shared/Plant";

export const INDEX = "# Index\n\nSee [[Pump skid notes]] and [[Line 3 guides]] and [[Drive spec]].\n";
export const LINE3 = "# Line 3 guides\n\nGuide spacing is 11-1/4 inch at the infeed.\n";
export const PUMP = "# Pump skid notes\n\nPicture: ![[Pump skid notes.assets/pic.png]]\n\nlast line\n";
export const CONVEYOR = "# Conveyor retrofit\n\nDrive sizing: [[Line 3 guides]]. Pump: [[Pump skid notes]].\n";
export const WIRING = "# Wiring\n\nPanel B, 24 V.\n";
export const OLD_PLAN = "# Old plan\n\nSuperseded.\n";
export const DRIVE = "# Drive spec\n\nTwo horsepower. Curve: ![[Drive spec.assets/curve.png]]\n\nBack to [[Index]].\n";
export const HANDBOOK = "# Handbook\n\nStart here.\n";
export const SITE = "# 2026-12-11 site visit\n\nWalked the line.\n";
export const FILAMENT = "# Filament\n\nPLA, 1.75 mm.\n";
export const SHOP_RULES = "# Shop rules\n\nSafety glasses on at the bench.\n";

/** Files of the Local library "Plant Notes". Binary files: { base64 }. */
export const localFiles = (): Record<string, string | { base64: string }> => ({
  "Index.md": INDEX,
  "Line 3 guides.md": LINE3,
  "apple.md": "# apple\n\nlowercase on purpose (sort order).\n",
  "Projects/Conveyor retrofit.md": CONVEYOR,
  "Projects/Pump skid notes.md": PUMP,
  "Projects/Pump skid notes.assets/pic.png": { base64: PNG_RED.toString("base64") },
  "Projects/Deep/Wiring.md": WIRING,
  "Archive/Old plan.md": OLD_PLAN,
  "zeta/Last.md": "# Last\n\nA folder whose name starts with a lowercase letter.\n",
});
export const sharedFiles = (): Record<string, string | { base64: string }> => ({
  "Handbook.md": HANDBOOK,
  "Specs/Drive spec.md": DRIVE,
  "Specs/Drive spec.assets/curve.png": { base64: PNG_BLUE.toString("base64") },
  "Meetings/2026-12-11 site visit.md": SITE,
});
export const shopFiles = (): Record<string, string | { base64: string }> => ({ "Printers/Filament.md": FILAMENT, "Shop rules.md": SHOP_RULES });

/** Names Distill refuses (":" and trailing dot/space, ISSUES 25): on disk (Linux) but never openable. */
export const ODD_NAMES = { colon: "Spec: draft.md", space: "Trailing.md ", folder: "Old stuff." } as const;
export const oddFiles = (): Record<string, string> => ({
  [ODD_NAMES.colon]: "# Spec draft\n",
  [ODD_NAMES.space]: "# Trailing\n",
  [`${ODD_NAMES.folder}/Inner.md`]: "# Inner\n",
});

export interface SeedOptions {
  host?: HostMode;
  /** Extra notes `Daily/2026-12-01.md` ... in "Shop notes", for the Recent limit. */
  daily?: number;
  odd?: boolean;
  /** Omit the second Local library. */
  noShop?: boolean;
  /** Omit the Shared library (a device with Local libraries only). */
  noShared?: boolean;
}

export function t4Seed(o: SeedOptions = {}): T4Seed {
  const shop = shopFiles();
  for (let i = 1; i <= (o.daily ?? 0); i++) shop[`Daily/2026-12-${String(i).padStart(2, "0")}.md`] = `# Day ${i}\n\nNothing special.\n`;
  const local = localFiles();
  if (o.odd) Object.assign(local, oddFiles());
  const libraries: T4Seed["libraries"] = [{ ...LOCAL, scope: "local", files: local }];
  if (!o.noShop) libraries.push({ ...SHOP, scope: "local", files: shop });
  if (!o.noShared) libraries.push({ ...SHARED, scope: "shared", files: sharedFiles() });
  return { libraries, host: o.host ?? "online" };
}

/** The title of a note file: "Pump skid notes.md" -> "Pump skid notes". */
export const stem = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
