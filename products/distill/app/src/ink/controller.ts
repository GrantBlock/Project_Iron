// SPDX-License-Identifier: AGPL-3.0-only
// T12: the page's side of the pen (test/T12-CONTRACT.md "UI ids and behaviour"). Not React: the shell subscribes. The drawing is a
// `.excalidraw.md` file in the note's `.assets/`, read and written through `platform.store` only; the cached SVG preview sits beside it.
import type { Platform } from "../platform/types";
import type { Tab, Workspace } from "../editor/workspace";
import { assetsFolderOf } from "../editor/assets";
import { inkEmbed, newInkName, parseInk, serializeInk, type InkElement, type InkScene } from "./format";

export type InkTool = "select" | "type" | "pen" | "highlighter" | "eraser" | "lasso" | "shape";
export interface InkState { open: boolean; tool: InkTool; color: string; elements: number; selected: number; saved: boolean; path: string | null; parses: number }
export type InkStatus = "Saving..." | "Saved" | "Unsaved ink";

/** The design's four inks (Canvas.dc.html, Draw ribbon). */
export const INKS = [
  { name: "Black", hex: "#0B0B0A" },
  { name: "Slate", hex: "#5C7474" },
  { name: "Red", hex: "#CC0414" },
  { name: "Cobalt", hex: "#345CC4" },
] as const;
/** (A) the design's highlight yellow. */
export const HIGHLIGHT = "#ECD434";
/** (A) the pen's and the highlighter's widths and opacities (contract: pen 1 to 4 and opaque, highlighter 8 or more and 50 or less). */
export const PEN_WIDTH = 2;
export const HIGHLIGHTER_WIDTH = 8;
export const HIGHLIGHTER_OPACITY = 40;
/** (A) autosave after the last change. */
export const INK_AUTOSAVE_MS = 600;

/** What the canvas component hands the controller (Excalidraw's own elements, plain objects). */
export interface InkCanvasApi {
  elements(): readonly InkElement[];
  appState(): Record<string, unknown>;
  files(): Record<string, unknown>;
}

export interface OpenDrawing {
  seq: number;
  library: string;
  path: string;
  /** The scene as read (Excalidraw's initial data). */
  scene: InkScene;
  compressed: boolean;
  /** Review r1 must-fix 2: the file's text as last read or written; a save keeps everything but the two parts Distill manages. */
  base: string;
}

export type InkPreview = { kind: "ok"; url: string; path: string } | { kind: "error"; reason: string } | { kind: "missing" };

const enc = new TextEncoder();
const dec = new TextDecoder();
const emptyScene = (): InkScene => ({ type: "excalidraw", version: 2, source: "https://excalidraw.com", elements: [], appState: { gridSize: null, viewBackgroundColor: "#ffffff" }, files: {} });
const sigOf = (els: readonly InkElement[]) => els.map((e) => `${e.id}:${String(e.version)}:${e.isDeleted ? 1 : 0}`).join("|");

export class InkController {
  available = false;
  drawing: OpenDrawing | null = null;
  tool: InkTool = "pen";
  color: string = INKS[0].hex;
  status: InkStatus = "Saved";
  error: string | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private seq = 0;
  private api: InkCanvasApi | null = null;
  private rev: string | null = null;
  private original = new Map<string, InkElement>();
  private loadedVersion = new Map<string, unknown>();
  private savedSig: string | null = null;
  private touched = false;
  private live: { elements: number; selected: number } = { elements: 0, selected: 0 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  /** Preview blob URLs per tab (`<tab>\n<library>\n<svg path>`), revoked when the tab closes (review r1 should-fix 3). */
  private svgUrls = new Map<string, string>();
  /** Review r1 should-fix 2: parses by revision, so a redraw of an unchanged drawing parses nothing. */
  private parsed = new Map<string, { rev: string; result: ReturnType<typeof parseInk> }>();
  parses = 0;
  private offWs: (() => void) | null = null;

  constructor(
    private platform: Platform,
    private ws: Workspace,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  private parseAt(library: string, path: string, rev: string, text: string): ReturnType<typeof parseInk> {
    const key = `${library}\n${path}`;
    const hit = this.parsed.get(key);
    if (hit && hit.rev === rev) return hit.result;
    this.parses++;
    const result = parseInk(text);
    this.parsed.set(key, { rev, result });
    return result;
  }
  /** Revokes the preview URLs of tabs that are no longer open. */
  private dropClosedTabs() {
    const open = new Set(this.ws.tabs.map((t) => t.id));
    for (const [k, url] of [...this.svgUrls]) {
      if (!open.has(k.slice(0, k.indexOf("\n")))) {
        URL.revokeObjectURL(url);
        this.svgUrls.delete(k);
      }
    }
  }

  async start(): Promise<void> {
    this.offWs?.();
    this.offWs = this.ws.subscribe(() => this.dropClosedTabs());
    try {
      this.available = (await this.platform.ink.status()).available;
    } catch {
      this.available = false;
    }
    this.emit();
  }

  /** The canvas's bundle is fetched ahead when the pointer comes to the pen (not at start-up: its parse would stall typing, A). */
  preload(): void {
    if (this.available) void loadExcalidraw().then(() => import("./InkCanvas")).catch(() => undefined);
  }

  state(): InkState {
    return { open: !!this.drawing, tool: this.tool, color: this.color, elements: this.live.elements, selected: this.live.selected, saved: this.status === "Saved", path: this.drawing?.path ?? null, parses: this.parses };
  }

  /** Why the pen is disabled for this tab, or null when it is enabled. */
  reason(tab: Tab): string | null {
    if (!this.available) return "Draw with pen: the pen is not available in this window (no ink support)";
    if (!tab.path || !tab.library) return "Draw with pen: save the note first, it has no file yet";
    return null;
  }

  // ---- the pen button -------------------------------------------------------------------------------------------------------------------
  async drawNew(tab: Tab): Promise<void> {
    if (this.reason(tab) || this.drawing) return;
    const library = tab.library!;
    const notePath = tab.path!;
    let file: string | null = null;
    let base = "";
    const ok = await this.ws.insertLater(tab.id, async () => {
      const folder = assetsFolderOf(notePath);
      const listed = await this.platform.store.list(library, folder).then((l) => l.map((x) => x.name), () => [] as string[]);
      const name = newInkName(listed);
      const path = `${folder}/${name}`;
      base = serializeInk(emptyScene());
      const { rev } = await this.platform.store.create(library, path, enc.encode(base));
      file = path;
      this.rev = rev;
      return inkEmbed(name);
    }).catch((e: unknown) => {
      this.error = `The drawing was not created: ${e instanceof Error ? e.message : String(e)}`;
      this.emit();
      return false;
    });
    if (file && (!ok || !this.ws.tabs.includes(tab))) {
      // Review r1 should-fix 4: the embed could not go in (the tab closed meanwhile): no drawing is left without its embed.
      await this.platform.store.delete(library, file).catch(() => undefined);
      return;
    }
    if (!ok || !file) return;
    this.openScene(library, file, emptyScene(), false, this.rev!, base);
  }

  // ---- embeds ------------------------------------------------------------------------------------------------------------------------
  /** Where an embed's drawing is: `<note>.assets/<target>`, then beside the note, then from the library root. */
  private candidates(tab: Tab, target: string): string[] {
    const dir = tab.path && tab.path.includes("/") ? tab.path.slice(0, tab.path.lastIndexOf("/") + 1) : "";
    const out = [tab.path ? `${assetsFolderOf(tab.path)}/${target}` : null, `${dir}${target}`, target].filter((x): x is string => !!x);
    return [...new Set(out)];
  }
  private async find(tab: Tab, target: string): Promise<{ path: string; text: string; rev: string } | null> {
    if (!tab.library) return null;
    for (const path of this.candidates(tab, target)) {
      try {
        const r = await this.platform.store.read(tab.library, path);
        return { path, text: dec.decode(r.bytes), rev: r.rev };
      } catch {
        /* the next place */
      }
    }
    return null;
  }
  /** The preview of an embed: the cached SVG (rendered and cached when it is missing), the reason a file cannot be read, or missing. */
  async preview(tab: Tab, target: string): Promise<InkPreview> {
    const hit = await this.find(tab, target);
    if (!hit || !tab.library) return { kind: "missing" };
    const r = this.parseAt(tab.library, hit.path, hit.rev, hit.text);
    if (!r.ok) return { kind: "error", reason: r.reason };
    const svgPath = hit.path.replace(/\.md$/i, "") + ".svg";
    const key = `${tab.id}\n${tab.library}\n${svgPath}`;
    const cached = this.svgUrls.get(key);
    if (cached) return { kind: "ok", url: cached, path: hit.path };
    let svg: string | null = null;
    try {
      svg = dec.decode((await this.platform.store.read(tab.library, svgPath)).bytes);
    } catch {
      try {
        svg = await renderSvg(r.scene);
        await this.writeFile(tab.library, svgPath, svg);
      } catch {
        if (svg === null) svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"></svg>';
      }
    }
    // Two draws of the same embed may race here: one URL per tab and drawing, the other is revoked at once.
    const raced = this.svgUrls.get(key);
    if (raced) return { kind: "ok", url: raced, path: hit.path };
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    if (!this.ws.tabs.includes(tab)) {
      URL.revokeObjectURL(url);
      return { kind: "missing" };
    }
    this.svgUrls.set(key, url);
    return { kind: "ok", url, path: hit.path };
  }
  /** A click on a preview opens the drawing again; an unreadable or missing one opens nothing. */
  async openEmbed(tab: Tab, target: string): Promise<void> {
    if (this.drawing || !tab.library) return;
    const hit = await this.find(tab, target);
    if (!hit) return;
    const r = this.parseAt(tab.library, hit.path, hit.rev, hit.text);
    if (!r.ok) return;
    this.openScene(tab.library, hit.path, r.scene, r.compressed, hit.rev, hit.text);
  }

  // ---- the open canvas ----------------------------------------------------------------------------------------------------------------
  private openScene(library: string, path: string, scene: InkScene, compressed: boolean, rev: string, base: string) {
    this.rev = rev;
    this.original = new Map(scene.elements.map((e) => [e.id, e]));
    this.loadedVersion = new Map();
    this.savedSig = null;
    this.touched = false;
    this.tool = "pen";
    this.color = INKS[0].hex;
    this.status = "Saved";
    this.error = null;
    this.live = { elements: scene.elements.filter((e) => !e.isDeleted).length, selected: 0 };
    this.savedSig = sigOf(scene.elements.filter((e) => !e.isDeleted));
    this.ready = false;
    this.drawing = { seq: ++this.seq, library, path, scene, compressed, base };
    this.emit();
  }
  /** True once the canvas is up and has the chosen tool (the tool bar shows the pressed tool from then on). */
  ready = false;
  attach(api: InkCanvasApi | null) {
    this.api = api;
  }
  setReady() {
    this.ready = true;
    this.emit();
  }
  /** The user put a pointer or a key on the canvas: from now on a changed scene is a change to save. */
  touch() {
    this.touched = true;
  }
  /** The canvas applies the tool and the ink at once (a stroke right after a click must have them). */
  applier: (() => void) | null = null;
  setTool(tool: InkTool) {
    this.tool = tool;
    this.applier?.();
    this.emit();
  }
  setColor(hex: string) {
    this.color = hex;
    if (this.tool !== "pen") this.tool = "pen";
    this.applier?.();
    this.emit();
  }
  /** T13 (A): a finished stroke is saved at once (a phone may close the page right after), not 600 ms later. */
  strokeDone() {
    void this.save();
  }
  /** Excalidraw's onChange. */
  changed(elements: readonly InkElement[], selectedIds: Record<string, unknown>) {
    if (!this.drawing) return;
    const live = elements.filter((e) => !e.isDeleted);
    const selected = live.filter((e) => selectedIds[e.id]).length;
    const sig = sigOf(live);
    if (!this.touched) {
      // Before any pointer or key the scene is Excalidraw's own reading of the file (fonts, normalised fields): not a change.
      this.savedSig = sig;
      for (const e of live) if (this.original.has(e.id)) this.loadedVersion.set(e.id, e.version);
    }
    const changed = sig !== this.savedSig;
    const counts = live.length !== this.live.elements || selected !== this.live.selected;
    this.live = { elements: live.length, selected };
    if (changed) {
      if (this.status !== "Saving...") this.status = "Unsaved ink";
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.save(), INK_AUTOSAVE_MS);
      this.emit();
    } else if (counts) this.emit();
  }

  private sceneToWrite(): { scene: InkScene; sig: string } | null {
    if (!this.drawing || !this.api) return null;
    const live = this.api.elements().filter((e) => !e.isDeleted);
    const elements = live.map((e) => {
      const o = this.original.get(e.id);
      return o && this.loadedVersion.get(e.id) === e.version ? o : (JSON.parse(JSON.stringify(e)) as InkElement);
    });
    const st = this.api.appState();
    const appState = { ...this.drawing.scene.appState, viewBackgroundColor: typeof st.viewBackgroundColor === "string" ? st.viewBackgroundColor : "#ffffff" };
    const files = { ...this.drawing.scene.files, ...this.api.files() };
    return { scene: { ...this.drawing.scene, elements, appState, files }, sig: sigOf(live) };
  }

  /** Writes the drawing and its SVG preview when the scene changed since the last save. */
  async save(): Promise<void> {
    clearTimeout(this.timer);
    // ISSUES 93: nothing the user did (no pointer or key on the canvas) is nothing to save, whatever Excalidraw's own reading of the file did meanwhile.
    if (!this.touched) return;
    if (this.saving) {
      await this.saving;
      if (!this.drawing) return;
    }
    const d = this.drawing;
    const next = this.sceneToWrite();
    if (!d || !next || next.sig === this.savedSig) return;
    const run = (async () => {
      this.status = "Saving...";
      this.emit();
      try {
        const text = serializeInk(next.scene, { compress: d.compressed, base: d.base });
        const r = await this.platform.store.write(d.library, d.path, enc.encode(text), { baseRev: this.rev ?? "" });
        if (!r.ok) throw new Error("the drawing changed on disk");
        this.rev = r.rev;
        d.base = text;
        this.savedSig = next.sig;
        const svgFile = d.path.replace(/\.md$/i, "") + ".svg";
        try {
          await this.writeFile(d.library, svgFile, await renderSvg(next.scene));
        } catch {
          /* the preview is a cache: the next view renders it again */
        }
        this.dropSvg(d.library, svgFile);
        this.parsed.delete(`${d.library}\n${d.path}`);
        this.ws.inkChanged(false);
        this.status = this.sceneToWrite()?.sig === this.savedSig ? "Saved" : "Unsaved ink";
        this.error = null;
      } catch (e) {
        this.status = "Unsaved ink";
        // Review r2 must-fix 2: a file Distill cannot save into without losing parts of it is not written; the canvas says why.
        const m = e instanceof Error ? e.message : String(e);
        this.error = m.startsWith("Not saved") ? m : `Not saved: ${m}`;
      }
      this.emit();
    })();
    this.saving = run;
    try {
      await run;
    } finally {
      if (this.saving === run) this.saving = null;
    }
  }

  private async writeFile(library: string, path: string, text: string) {
    const bytes = enc.encode(text);
    const rev = await this.platform.store.read(library, path).then((r) => r.rev, () => null);
    if (rev === null) await this.platform.store.create(library, path, bytes);
    else await this.platform.store.write(library, path, bytes, { baseRev: rev });
  }
  private dropSvg(library: string, path: string) {
    for (const [k, url] of [...this.svgUrls]) {
      if (k.endsWith(`\n${library}\n${path}`)) {
        URL.revokeObjectURL(url);
        this.svgUrls.delete(k);
      }
    }
  }

  /** Done and Escape: save, close, focus back in the editor. */
  async close(): Promise<void> {
    if (!this.drawing) return;
    await this.save();
    this.drawing = null;
    this.api = null;
    this.ready = false;
    this.live = { elements: 0, selected: 0 };
    this.emit();
    this.ws.focusEditor();
    this.ws.inkChanged(true);
  }
}

/** Excalidraw's own SVG export, loaded with the canvas (lazily). */
async function renderSvg(scene: InkScene): Promise<string> {
  const { exportScene } = await loadExcalidraw();
  // (A) fonts are not inlined: subsetting needs eval and workers, which the desktop CSP refuses; the preview's text falls back to a system font.
  const svg = await exportScene({
    type: "svg",
    config: { skipInliningFonts: true } as never,
    data: {
      elements: scene.elements.filter((e) => !e.isDeleted) as never,
      appState: { viewBackgroundColor: typeof scene.appState.viewBackgroundColor === "string" ? scene.appState.viewBackgroundColor : "#ffffff" } as never,
      files: scene.files as never,
    },
  });
  return svg.outerHTML;
}

/** The Excalidraw bundle, loaded when the first canvas or preview needs it; its fonts come from the app (no CDN). */
export function loadExcalidraw() {
  if (typeof window !== "undefined") {
    const w = window as unknown as { EXCALIDRAW_ASSET_PATH?: string };
    // T13: mountDistill says where the build is (its mount.js); else the page is the build's own.
    w.EXCALIDRAW_ASSET_PATH = new URL("excalidraw-assets/", (window as unknown as { __distillAssetBase?: string }).__distillAssetBase ?? document.baseURI).href;
  }
  return import("@excalidraw/excalidraw");
}
