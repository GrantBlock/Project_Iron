/**
 * The read-only test hook `window.__designer.state()` (products/designer/reference/HOOK.md).
 *
 * The reference specs read the Designer's state through it, the same way on the P08 prototype
 * and on the app. It only reads: `state()` returns a fresh plain copy of the component's state
 * and changes nothing. It never throws: on any error it returns `emptyDesignerState()`.
 * The Designer installs it in the browser only (in a layout effect) and removes it on unmount.
 */
import { useLayoutEffect, useRef } from "react";

export type DesignerView = "iso" | "front" | "top" | "right";
export type DesignerDisplay = "shaded" | "wire";
export type DesignerTab = "chat" | "parts" | "details";

export interface DesignerStatePart {
  /** "Frame", "Roller bed", ... */
  name: string;
  /** Body count shown on the row. */
  bodies: number;
  /** False while hidden with the eye. */
  shown: boolean;
}

export interface DesignerStateMessage {
  role: "user" | "assistant";
  /** The message body only (no "You" label, no reference chip). */
  text: string;
}

/** The exact shape of `window.__designer.state()` (HOOK.md). */
export interface DesignerState {
  /** The current version's name, e.g. "Original"; "" while there is none. */
  version: string;
  /** Version names in strip order. */
  versions: string[];
  /** The Parts list, in model order. */
  parts: DesignerStatePart[];
  /** Name of the selected part; null when none. */
  selected: string | null;
  /** Names of hidden parts, in list order. */
  hidden: string[];
  /** The pressed standard-view button; null after orbiting (or with no viewer). */
  view: DesignerView | null;
  display: DesignerDisplay;
  /** Degrees, rounded; null with no viewer. */
  camera: { yaw: number; pitch: number } | null;
  tab: DesignerTab;
  details: { title: string; rows: Record<string, string> };
  messages: DesignerStateMessage[];
  /** A reply is pending. */
  busy: boolean;
  /** The phone layout is in use. */
  phone: boolean;
  /** CSS pixel size of the 3D view; null with no viewer. */
  canvas: { width: number; height: number } | null;
}

/** What `window.__designer` holds. */
export interface DesignerTestHook {
  state(): DesignerState;
}

declare global {
  interface Window {
    __designer?: DesignerTestHook;
  }
}

/**
 * The state with nothing loaded: no versions, parts or messages, no viewer (view, camera and
 * canvas null), Shaded display, Chat tab, desktop layout, not busy.
 */
export function emptyDesignerState(): DesignerState {
  return {
    version: "",
    versions: [],
    parts: [],
    selected: null,
    hidden: [],
    view: null,
    display: "shaded",
    camera: null,
    tab: "chat",
    details: { title: "", rows: {} },
    messages: [],
    busy: false,
    phone: false,
    canvas: null,
  };
}

const VIEWS: readonly string[] = ["iso", "front", "top", "right"];
const DISPLAYS: readonly string[] = ["shaded", "wire"];
const TABS: readonly string[] = ["chat", "parts", "details"];

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);
const oneOf = <T extends string>(v: unknown, allowed: readonly string[], fallback: T): T =>
  typeof v === "string" && allowed.includes(v) ? (v as T) : fallback;

/**
 * A plain, fully owned copy of `input` in the HOOK.md shape: missing or malformed fields become
 * the `emptyDesignerState()` defaults, so a caller can neither break the shape nor reach the
 * component's own objects through the result.
 */
export function normalizeDesignerState(input: Partial<DesignerState> | null | undefined): DesignerState {
  const empty = emptyDesignerState();
  if (!input || typeof input !== "object") return empty;
  const parts = Array.isArray(input.parts)
    ? input.parts
        .filter((p) => p && typeof p === "object" && typeof p.name === "string")
        .map((p) => ({ name: p.name, bodies: num(p.bodies), shown: p.shown !== false }))
    : [];
  const rows: Record<string, string> = {};
  const inRows = input.details && typeof input.details === "object" ? input.details.rows : undefined;
  if (inRows && typeof inRows === "object") {
    for (const [k, v] of Object.entries(inRows)) if (typeof v === "string") rows[k] = v;
  }
  const camera = input.camera && typeof input.camera === "object" ? input.camera : null;
  const canvas = input.canvas && typeof input.canvas === "object" ? input.canvas : null;
  return {
    version: str(input.version),
    versions: strings(input.versions),
    parts,
    selected: typeof input.selected === "string" ? input.selected : null,
    hidden: strings(input.hidden),
    view: typeof input.view === "string" && VIEWS.includes(input.view) ? input.view : null,
    display: oneOf(input.display, DISPLAYS, empty.display),
    camera: camera ? { yaw: Math.round(num(camera.yaw)), pitch: Math.round(num(camera.pitch)) } : null,
    tab: oneOf(input.tab, TABS, empty.tab),
    details: { title: str(input.details?.title), rows },
    messages: Array.isArray(input.messages)
      ? input.messages
          .filter((m) => m && typeof m === "object" && (m.role === "user" || m.role === "assistant"))
          .map((m) => ({ role: m.role, text: str(m.text) }))
      : [],
    busy: input.busy === true,
    phone: input.phone === true,
    canvas: canvas ? { width: num(canvas.width), height: num(canvas.height) } : null,
  };
}

/**
 * Installs `target.__designer = { state }`, where `state()` returns `normalizeDesignerState(read())`
 * and falls back to `emptyDesignerState()` if `read` throws. The property is read-only
 * (not writable, the hook object frozen). Returns the uninstall function: it removes the hook
 * only while it is still this one, so a later Designer's hook survives an earlier one's unmount.
 */
export function installDesignerTestHook(read: () => Partial<DesignerState>, target: Window = window): () => void {
  const hook: DesignerTestHook = Object.freeze({
    state(): DesignerState {
      try {
        return normalizeDesignerState(read());
      } catch {
        return emptyDesignerState();
      }
    },
  });
  try {
    Object.defineProperty(target, "__designer", { value: hook, configurable: true, enumerable: false, writable: false });
  } catch {
    return () => {};
  }
  return () => {
    try {
      if (target.__designer === hook) delete target.__designer;
    } catch {
      // Nothing to undo.
    }
  };
}

/**
 * Keeps `window.__designer.state()` reading `state`, the component's current state. Browser only:
 * effects do not run on the server. Removed on unmount. Layout effects, so the hook is installed
 * and reads the committed state as soon as React commits, before paint and before any passive
 * effect: `state()` is never one render behind.
 */
export function useDesignerTestHook(state: Partial<DesignerState>): void {
  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  });
  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    return installDesignerTestHook(() => latest.current, window);
  }, []);
}
