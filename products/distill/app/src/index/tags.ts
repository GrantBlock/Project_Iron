// SPDX-License-Identifier: AGPL-3.0-only
// The left sidebar's tag tree (T6): nested tags (`plant/line-2`) under their parents, counts per note.
export interface TagNode { tag: string; name: string; count: number; own: number; children: TagNode[] }

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `noteTags`: one array of lower-case tags per note. `count` = notes with the tag or one below it (each once); `own` = exactly it. */
export function buildTagTree(noteTags: string[][]): TagNode[] {
  const under = new Map<string, Set<number>>();
  const own = new Map<string, Set<number>>();
  const add = (m: Map<string, Set<number>>, k: string, n: number) => {
    let s = m.get(k);
    if (!s) m.set(k, (s = new Set()));
    s.add(n);
  };
  noteTags.forEach((tags, n) => {
    for (const tag of new Set(tags)) {
      if (tag === "") continue;
      add(own, tag, n);
      const parts = tag.split("/");
      for (let i = 1; i <= parts.length; i++) add(under, parts.slice(0, i).join("/"), n);
    }
  });
  const build = (prefix: string): TagNode[] => {
    const names = new Set<string>();
    for (const k of under.keys()) {
      if (prefix === "") names.add(k.split("/")[0]);
      else if (k.startsWith(prefix + "/")) names.add(k.slice(prefix.length + 1).split("/")[0]);
    }
    return [...names].sort(cmp).map((name) => {
      const tag = prefix === "" ? name : `${prefix}/${name}`;
      return { tag, name, count: under.get(tag)?.size ?? 0, own: own.get(tag)?.size ?? 0, children: build(tag) };
    });
  };
  return build("");
}

/** The tree flattened in display order with depth, honouring which parents are expanded. */
export function visibleRows(tree: TagNode[], expanded: (tag: string) => boolean, depth = 0): { node: TagNode; depth: number }[] {
  const out: { node: TagNode; depth: number }[] = [];
  for (const n of tree) {
    out.push({ node: n, depth });
    if (n.children.length && expanded(n.tag)) out.push(...visibleRows(n.children, expanded, depth + 1));
  }
  return out;
}
