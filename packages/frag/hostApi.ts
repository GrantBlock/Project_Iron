// T8a: the Host API (products/frag/START.md "How Frag fits the apps", SPEC.md "Hosts", D2, D14, D23). Every app that mounts Frag
// (the Frag app, Collide, Shatter) implements HostApi; Frag only talks to this. Pure: no React, no Electron, no Node.

export const HOST_API_VERSION = "1.0";
/** The version of packages/frag/package.json, as a literal (hosts pin it, D23; index.test.ts keeps the two equal). */
export const FRAG_PACKAGE_VERSION = "0.1.0";

/** CSS px, relative to the host window's page. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewingArea {
  id: string;
  label: string;
  webContentsId: number;
  rect: Rect;
}

/** (A) START.md says capture() returns a PNG buffer; the panel runs in the page and the engine in the main process, so the host
 *  saves the PNG (webContents.capturePage(rect)) into Frag/Local/captures and hands back its path and a data: URL instead. */
export interface HostCapture {
  /** The PNG the host saved in Frag/Local/captures/ (the engine only reads files there). */
  path: string;
  /** The same PNG as a data: URL, for the thumbnail. */
  dataUrl: string;
  /** Pixels of the PNG. */
  width: number;
  height: number;
  /** "Collide", or "Shatter" + node:port: shown under the thumbnail (D14). */
  label: string;
}

export interface HostContext {
  app: string;
  area: string;
  title?: string;
  detail?: string;
}

export interface ToolbarButtonDef {
  id: string;
  label: string;
  title?: string;
  onClick: () => void;
}

export interface HotkeyDef {
  id: string;
  accelerator: string;
  onPress: () => void;
}

export interface PanelParts {
  header: HTMLElement;
  thread: HTMLElement;
  composer: HTMLElement;
}

export interface HostApi {
  apiVersion: string;
  listViewingAreas(): ViewingArea[];
  /** An id of listViewingAreas(). */
  activeViewingArea(): string;
  /** rect: a sub-rectangle of that area; rejects for an unknown id. */
  capture(id: string, rect?: Rect): Promise<HostCapture>;
  getContext(id: string): HostContext;
  mountPanel(el: HTMLElement): void;
  unmountPanel(): void;
  /** Optional (Shatter places the parts around its own rows). */
  mountPanelParts?(parts: PanelParts): void;
  /** Returns a remover. */
  addToolbarButton(def: ToolbarButtonDef): () => void;
  /** Returns a remover. */
  registerHotkey(def: HotkeyDef): () => void;
  /** The app's Local/Shared store and host connection (packages/scope); null when the host has none. */
  scope(): unknown;
}

export type AskFn = (req: { prompt: string; imagePath?: string }) => Promise<{ answer: string; seen: string[]; assumed: string[] }>;
export type PanelHost = Pick<HostApi, "listViewingAreas" | "activeViewingArea" | "capture" | "getContext">;

const FUNCTIONS = ["listViewingAreas", "activeViewingArea", "capture", "getContext", "mountPanel", "unmountPanel", "addToolbarButton", "registerHotkey", "scope"] as const;
export const HOST_API_REQUIRED: readonly string[] = ["apiVersion", ...FUNCTIONS];
export const HOST_API_OPTIONAL: readonly string[] = ["mountPanelParts"];

const major = (v: string) => v.split(".")[0];

/** null when `host` is a usable Host API host of this major version; else a plain-language reason naming what is wrong. */
export function checkHost(host: unknown): string | null {
  if (typeof host !== "object" || host === null || Array.isArray(host)) return "The host is not a Host API object.";
  const h = host as Record<string, unknown>;
  if (typeof h.apiVersion !== "string") return "The host has no apiVersion string.";
  for (const name of FUNCTIONS) if (typeof h[name] !== "function") return `The host has no ${name} function.`;
  for (const name of HOST_API_OPTIONAL) if (h[name] !== undefined && typeof h[name] !== "function") return `The host's ${name} is not a function.`;
  if (major(h.apiVersion) !== major(HOST_API_VERSION)) return `The host implements Host API ${h.apiVersion}; this Frag needs ${HOST_API_VERSION}.`;
  return null;
}
