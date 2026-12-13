// SPDX-License-Identifier: Apache-2.0
// mergeJolt: a three-way merge of two versions of one .jolt, path by path (format/test/CONTRACT.md "mergeJolt").
import { JoltFormatError, type Limits } from "./errors";
import { readArchive, writeJolt } from "./jolt";
import type { Manifest, ManifestItem } from "./manifest";
import { isSafePath, pathKey } from "./paths";

export interface MergeResult {
  bytes: Uint8Array;
  copies: { path: string; copyPath: string }[];
}

const equal = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

function joltOf(bytes: Uint8Array, limits?: Partial<Limits>) {
  const r = readArchive(bytes, { limits });
  if (!r.isJolt) throw new JoltFormatError("not_jolt", "a plain zip cannot be merged");
  return { manifest: r.manifest, files: new Map(r.entries.map((e) => [e.path, e.bytes!])) };
}

/** `<dir>/<stem> (<device>[ n]).<ext>`; no extension or a dotfile: `<name> (<device>[ n])`. */
export function copyName(path: string, device: string, n = 1): string {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1);
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const tag = n > 1 ? ` (${device} ${n})` : ` (${device})`;
  return dot > 0 ? `${dir}${name.slice(0, dot)}${tag}${name.slice(dot)}` : `${dir}${name}${tag}`;
}

const later = (a: string, b: string): string => (Date.parse(b) > Date.parse(a) ? b : a);

export function mergeJolt(
  base: Uint8Array | undefined,
  mine: Uint8Array,
  theirs: Uint8Array,
  opts: { theirDevice: string; limits?: Partial<Limits> },
): MergeResult {
  const dev = opts?.theirDevice;
  if (typeof dev !== "string" || dev.trim() === "" || /[/\\\u0000]/.test(dev) || dev.includes("..") || !isSafePath(copyName("a.b", dev))) {
    throw new JoltFormatError("bad_name", `device name ${JSON.stringify(dev)} cannot name a copy`);
  }
  const M = joltOf(mine, opts.limits);
  const T = joltOf(theirs, opts.limits);
  const B = base === undefined ? undefined : joltOf(base, opts.limits);
  if (M.manifest.id !== T.manifest.id) throw new JoltFormatError("id_mismatch", "mine and theirs are different sessions");

  const all = new Set<string>([...M.files.keys(), ...T.files.keys(), ...(B ? B.files.keys() : [])]);
  const result = new Map<string, Uint8Array>();
  const clashes: string[] = [];
  for (const p of all) {
    const b = B?.files.get(p);
    const m = M.files.get(p);
    const t = T.files.get(p);
    const mChanged = m !== undefined && (b === undefined || !equal(m, b));
    const tChanged = t !== undefined && (b === undefined || !equal(t, b));
    if (m !== undefined && t !== undefined) {
      if (equal(m, t) || !tChanged) result.set(p, m);
      else if (!mChanged) result.set(p, t);
      else {
        result.set(p, m);
        clashes.push(p);
      }
    } else if (m !== undefined) {
      if (b === undefined || mChanged) result.set(p, m);
    } else if (t !== undefined) {
      if (b === undefined || tChanged) result.set(p, t);
    }
  }

  const taken = new Set([...result.keys()].map(pathKey));
  const copies: { path: string; copyPath: string }[] = [];
  for (const p of clashes.sort()) {
    let n = 1;
    let c = copyName(p, dev, n);
    while (taken.has(pathKey(c))) c = copyName(p, dev, ++n);
    taken.add(pathKey(c));
    result.set(c, T.files.get(p)!);
    copies.push({ path: p, copyPath: c });
  }

  const mineItems = new Set(M.manifest.items.map((i) => i.path));
  const items: ManifestItem[] = [...M.manifest.items, ...T.manifest.items.filter((i) => !mineItems.has(i.path))];
  for (const c of copies) {
    const theirItem = T.manifest.items.find((i) => i.path === c.path);
    if (theirItem) items.push({ ...theirItem, path: c.copyPath });
  }
  const manifest: Manifest = {
    ...M.manifest,
    modified: later(M.manifest.modified, T.manifest.modified),
    version: Math.max(M.manifest.version, T.manifest.version) + 1,
    items: items.filter((i) => result.has(i.path)),
  };
  const paths = [...result.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { bytes: writeJolt({ manifest, limits: opts.limits, entries: paths.map((p) => ({ path: p, bytes: result.get(p)! })) }), copies };
}
