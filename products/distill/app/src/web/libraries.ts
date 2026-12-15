// SPDX-License-Identifier: AGPL-3.0-only
// T13 (A): a host that gave no libraries: each folder under its `Shared/` folder is a Shared library. Pure.
export interface WebLibrary { id: string; name: string; root: string }

export function librariesFromListing(entries: { name: string; kind: "file" | "dir" }[]): WebLibrary[] {
  const dirs = entries.filter((e) => e.kind === "dir" && !e.name.startsWith(".")).map((e) => e.name);
  dirs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const used = new Set<string>();
  return dirs.map((name) => {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "library";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { id, name, root: `Shared/${name}` };
  });
}
