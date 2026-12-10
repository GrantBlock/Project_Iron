/**
 * Grouping a model's nodes into parts by name, the prototype's rule: "frame_1" … "frame_10" are
 * the part "Frame", "roller_bed_3" is "Roller bed". A trailing number after "_", "-" or a space is
 * dropped, other underscores and hyphens read as spaces, the first letter is upper case and the
 * rest keeps its case. One rule for the viewer and for a GLB version's parts (`partsFromGlb`).
 */
import { Mesh, type Object3D } from "three";

/**
 * The part a node name belongs to: "roller_bed_3" -> "Roller bed", "Roller_Bed_3" -> "Roller Bed",
 * "frame-1" -> "Frame", "motor2" -> "Motor2"; "" -> "Part".
 */
export function partLabel(name: string): string {
  const base = name.trim().replace(/[\s_-]+\d+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() || "part";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** A node's name as written in the file (GLTFLoader keeps it in userData.name; .name has spaces as "_"). */
export function nodeName(o: Object3D): string {
  const original = (o.userData as { name?: unknown }).name;
  return typeof original === "string" ? original : o.name;
}

/** A node of a model tree: a three.js object, or `partsFromGlb`'s mirror of a GLB's nodes. */
export interface TreeNode<T> {
  readonly children: readonly T[];
}

/**
 * The nodes whose names are parts: the scene's top-level nodes, or, while the scene is a single
 * unnamed wrapper (a node with children and no mesh, as some exporters write), its children.
 * `isMesh` tells a body from a wrapper (default: a three.js Mesh).
 */
export function partNodes<T extends TreeNode<T>>(scene: TreeNode<T>, isMesh: (node: T) => boolean = (n) => n instanceof Mesh): T[] {
  let level: TreeNode<T> = scene;
  while (level.children.length === 1 && !isMesh(level.children[0]) && level.children[0].children.length > 0) {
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
