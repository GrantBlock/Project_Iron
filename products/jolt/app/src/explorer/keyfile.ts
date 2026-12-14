// SPDX-License-Identifier: AGPL-3.0-only
// T4 (J8): the key-file rule. A file going into Shared from outside it whose base name looks like a key or secrets file is
// warned about ("This looks like a key or secrets file"); the log carries the pattern id only, never the name or content.
// test/T4-CONTRACT.md section 6.

export const KEY_PATTERNS = [".env", "*.pem", "*.key", "id_*"] as const;
export type KeyPattern = (typeof KEY_PATTERNS)[number];

/** The base name of a path with `/` or `\` separators. */
export function baseName(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut >= 0 ? path.slice(cut + 1) : path;
}

/** The J8 pattern a name matches (base name, case-insensitive), or null. */
export function keyFilePattern(name: string): KeyPattern | null {
  const base = baseName(name).toLowerCase();
  if (base === "") return null;
  if (base === ".env" || base.startsWith(".env.")) return ".env";
  if (base.endsWith(".pem")) return "*.pem";
  if (base.endsWith(".key")) return "*.key";
  if (base.startsWith("id_")) return "id_*";
  return null;
}

/** The matching names with their pattern, once each, in input order. */
export function keyFileMatches(names: readonly string[]): { name: string; pattern: KeyPattern }[] {
  const out: { name: string; pattern: KeyPattern }[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) continue;
    const pattern = keyFilePattern(name);
    if (pattern === null) continue;
    seen.add(name);
    out.push({ name, pattern });
  }
  return out;
}
