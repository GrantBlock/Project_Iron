// T9: Open port's pure pieces, shared by the renderer and the main process (no Node or Electron imports): the common
// ports a scan tries, `<node>:<port>` input, what a port opens as (the PortConnection, D23) and Settings → Saved ports.
import type { Shortcut } from "../shortcut";

/** The ports a scan tries, in this order (ticket (A)): VNC 5900–5903, then common web ports. */
export const COMMON_PORTS: readonly number[] = Object.freeze([5900, 5901, 5902, 5903, 80, 443, 3000, 5173, 8080, 8088]);

/** A node: a mesh name or address (letters, digits, `.` and `-`), the same rule as the CLI and the local port. */
const NODE = /^[A-Za-z0-9.-]{1,253}$/;
const DIGITS = /^\d{1,5}$/;

export type PortKind = "vnc" | "web";
/** An open port in a session (D23): web opens in T7's web view, vnc in T8's viewer. */
export interface PortConnection {
  node: string;
  port: number;
  kind: PortKind;
  target: string;
}

export const validNode = (node: string) => NODE.test(node);

/** Review: node names are user text, so records keyed by node have no prototype ("constructor", "toString", ...). */
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const emptyRecord = (): Record<string, number[]> => Object.create(null) as Record<string, number[]>;

/** A whole number 1–65535 from its digits, else null. */
export function portOf(text: string): number | null {
  if (!DIGITS.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= 65535 ? n : null;
}

export type NodePort = { ok: true; node: string; port: number } | { ok: false; error: string };

/** `<node>:<port>`, whitespace around it ignored. */
export function validateNodePort(text: string): NodePort {
  const t = text.trim();
  if (!t) return { ok: false, error: "Type a node and a port, like pc-2:8080." };
  const i = t.indexOf(":");
  if (i < 0) return validNode(t) ? { ok: false, error: `Add the port after the node, like ${t}:8080.` } : { ok: false, error: "Type a node and a port, like pc-2:8080: the node may hold letters, digits, '.' and '-'." };
  const node = t.slice(0, i);
  const rest = t.slice(i + 1);
  // A URL ("http://pc-2:80") is not a node.
  if (!node || !validNode(node) || rest.startsWith("//")) return { ok: false, error: "The node may hold letters, digits, '.' and '-' only (up to 253), like pc-2:8080." };
  const port = portOf(rest);
  if (port === null) return { ok: false, error: "The port is a whole number from 1 to 65535, like pc-2:8080." };
  return { ok: true, node, port };
}

/** 5900–5903 and Settings → VNC ports open as vnc; everything else as web (A). */
export function portKind(port: number, vncPorts: readonly number[] = []): PortKind {
  return (port >= 5900 && port <= 5903) || vncPorts.includes(port) ? "vnc" : "web";
}

/** The PortConnection of node:port. web: http://node:port (80 → http://node, 443 → https://node). */
export function connectionFor(node: string, port: number, vncPorts: readonly number[] = []): PortConnection {
  const kind = portKind(port, vncPorts);
  const target = kind === "vnc" ? `${node}:${port}` : port === 443 ? `https://${node}` : port === 80 ? `http://${node}` : `http://${node}:${port}`;
  return { node, port, kind, target };
}

/** Settings → Saved ports: `node:port` tokens separated by commas and/or whitespace; null when a token is bad. */
export function parseSavedPorts(text: string): Record<string, number[]> | null {
  const out = emptyRecord();
  for (const tok of text.split(/[\s,]+/).filter(Boolean)) {
    const r = validateNodePort(tok);
    if (!r.ok) return null;
    if (!has(out, r.node)) out[r.node] = [];
    const list = out[r.node];
    if (!list.includes(r.port)) list.push(r.port);
  }
  return out;
}

export function formatSavedPorts(saved: Record<string, number[]>): string {
  return Object.entries(saved)
    .flatMap(([node, ports]) => ports.map((p) => `${node}:${p}`))
    .join(", ");
}

/** Saved ports from anything (localStorage): bad nodes or ports dropped. */
export function readSavedPorts(raw: unknown): Record<string, number[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = emptyRecord();
  for (const [node, ports] of Object.entries(raw as Record<string, unknown>)) {
    if (!validNode(node) || !Array.isArray(ports)) continue;
    const ok = [...new Set(ports.filter((p): p is number => Number.isInteger(p) && (p as number) >= 1 && (p as number) <= 65535))];
    if (ok.length) out[node] = ok;
  }
  return out;
}

/** One more saved port (kept once, in saved order). */
export function addSavedPort(saved: Record<string, number[]>, node: string, port: number): Record<string, number[]> {
  const list = has(saved, node) && Array.isArray(saved[node]) ? saved[node] : [];
  if (list.includes(port)) return saved;
  const out = emptyRecord();
  for (const [k, v] of Object.entries(saved)) out[k] = v;
  out[node] = [...list, port];
  return out;
}

/** The id of a PortConnection where a shortcut id is expected (T7's web view, T8's VNC service). */
export const portShortcutId = (node: string, port: number) => `port-${node}-${port}`;

/** A PortConnection as the shortcut T7's web view and T8's VNC view show (never saved in shortcuts.json). */
export function portShortcut(c: PortConnection): Shortcut {
  return { id: portShortcutId(c.node, c.port), label: `${c.node}:${c.port}`, type: c.kind, target: c.target, opensIn: c.kind === "web" ? "viewing-area" : "vnc-embedded" };
}
