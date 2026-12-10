/**
 * Grouping a model's nodes into parts by name, the prototype's rule: "frame_1" … "frame_10" are
 * the part "Frame", "roller_bed_3" is "Roller bed". A trailing "_<number>" is dropped, other
 * underscores read as spaces, and the first letter is upper case.
 */
import { Mesh, type Object3D } from "three";

/** The part a node name belongs to: "roller_bed_3" -> "Roller bed"; "" -> "Part". */
export function partLabel(name: string): string {
  const base = name.trim().replace(/_\d+$/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim() || "part";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** A node's name as written in the file (GLTFLoader keeps it in userData.name; .name has spaces as "_"). */
export function nodeName(o: Object3D): string {
  const original = (o.userData as { name?: unknown }).name;
  return typeof original === "string" ? original : o.name;
}

/**
 * The nodes whose names are parts: the scene's top-level nodes, or, while the scene is a single
 * unnamed wrapper (a node with children and no mesh, as some exporters write), its children.
 */
export function partNodes(scene: Object3D): Object3D[] {
  let level = scene;
  while (level.children.length === 1 && !(level.children[0] instanceof Mesh) && level.children[0].children.length > 0) {
    level = level.children[0];
  }
  return [...level.children];
}

export interface PartGroup<T> {
  name: string;
  nodes: T[];
}

/** Groups `nodes` by `partLabel(name(node))`, parts in order of first appearance. */
export function groupByPart<T>(nodes: readonly T[], name: (node: T) => string): PartGroup<T>[] {
  const parts = new Map<string, PartGroup<T>>();
  for (const node of nodes) {
    const label = partLabel(name(node));
    let part = parts.get(label);
    if (!part) parts.set(label, (part = { name: label, nodes: [] }));
    part.nodes.push(node);
  }
  return [...parts.values()];
}

/** Number of meshes under `o` (its bodies), `o` included. */
export function countMeshes(o: Object3D): number {
  let n = 0;
  o.traverse((x) => {
    if (x instanceof Mesh) n += 1;
  });
  return n;
}
