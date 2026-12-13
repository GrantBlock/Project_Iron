// SPDX-License-Identifier: AGPL-3.0-only
// T4: the name clash prompt (Keep both, Replace, Skip). Names compare without regard to case (Windows, A).
// test/T4-CONTRACT.md section 5.

export type ClashChoice = "keep-both" | "replace" | "skip";
export type ClashResult = { action: "write"; name: string; replace?: true } | { action: "skip" };

function lowerSet(names: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const n of names) out.add(n.toLowerCase());
  return out;
}

/** `report.txt` -> `report (2).txt`, counting up while the name is taken; a leading dot belongs to the name. */
export function keepBothName(name: string, taken: Iterable<string>): string {
  const used = lowerSet(taken);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** Incoming names that already exist, case-insensitive, once each, in incoming order. */
export function findClashes(incoming: readonly string[], existing: Iterable<string>): string[] {
  const have = lowerSet(existing);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of incoming) {
    const key = name.toLowerCase();
    if (!have.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function resolveClash(name: string, taken: Iterable<string>, choice: ClashChoice): ClashResult {
  const list = [...taken];
  if (!lowerSet(list).has(name.toLowerCase())) return { action: "write", name };
  if (choice === "skip") return { action: "skip" };
  if (choice === "replace") return { action: "write", name, replace: true };
  return { action: "write", name: keepBothName(name, list) };
}
