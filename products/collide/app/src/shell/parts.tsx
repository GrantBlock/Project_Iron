// The pieces of the layout shell (RUN3 T31), after ../../../layout-prototype.html:
// tab bar, tab header, blank canvas, the two ask-first splash screens, toasts, the Settings tab and a zip file's tab.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Icon } from "../ds";
import { ICON_URLS } from "../ds/icons";
// Inside the app the logo is the design system's mark, used as a mask so it always takes the font colour
// (--t1): black in light themes, white in dark (Grant, 2026-12-11). The blue icon (collide-icon-512.svg,
// favicon.svg) is for use outside the app.
import logoUrl from "../../../design-system/assets/logo/collide-mark-app.svg?url";
import type { Settings } from "./prefs";
import type { StorageInfo } from "../native/bridge";
import { UpdatesCard } from "./UpdatesCard";
import type { Tab, TabKind } from "./tabs";
import { SAVE_FORMATS, type SaveFormat } from "../io/saveAs";

const LOGO_MASK = `url("${logoUrl}") center / contain no-repeat`;
export const Logo = () => (
  <span className="logo" role="img" aria-label="Collide" style={{ mask: LOGO_MASK, WebkitMask: LOGO_MASK }} />
);

const TAB_ICON: Record<TabKind, string> = { snip: "scissors", markdown: "file-text", pdf: "file-type", image: "image", file: "file", settings: "settings" };
export const tabIcon = (kind: TabKind) => TAB_ICON[kind];

/** Tabs on the canvas: a dot for changed (amber) or saved (green), × or a middle click closes. */
export function TabBar({ tabs, active, onActivate, onClose }: { tabs: readonly Tab[]; active: string | null; onActivate: (id: string) => void; onClose: (id: string) => void }) {
  if (tabs.length === 0) return null;
  return (
    <div className="tabbar" role="tablist" aria-label="Open items">
      {tabs.map((t) => (
        <div
          key={t.id}
          className={`tab${t.id === active ? " on" : ""}`}
          role="tab"
          aria-selected={t.id === active}
          tabIndex={t.id === active ? 0 : -1}
          title={`${t.title}${t.dirty ? " · unsaved changes" : " · saved"}`}
          onClick={() => onActivate(t.id)}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) onActivate(t.id);
          }}
          onMouseDown={(e) => {
            // A middle click closes; stop the browser's scroll cursor.
            if (e.button === 1) e.preventDefault();
          }}
          onAuxClick={(e) => {
            if (e.button === 1) onClose(t.id);
          }}
        >
          <Icon name={tabIcon(t.kind)} size={14} />
          <span className="tn">{t.title}</span>
          <span className={`sdot ${t.dirty ? "changed" : "saved"}`} role="img" aria-label={t.dirty ? "Unsaved changes" : "Saved"} />
          <button
            type="button"
            className="tx"
            aria-label={`Close ${t.title}`}
            title="Close (Ctrl+W)"
            onClick={(e) => {
              e.stopPropagation();
              onClose(t.id);
            }}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export interface HeadProps {
  kind: TabKind;
  name: string;
  path: string;
  dirty: boolean;
  /** What the right-hand state says when nothing is unsaved. */
  savedLabel?: string;
  onSave?: () => void;
  canSave?: boolean;
  onClose: () => void;
  /** Phone: opens Recents. */
  onMenu: () => void;
  /** Controls after the name (the Markdown editor's Edit / Preview), and after Save (full width, hide the toolbar). */
  extra?: ReactNode;
  tail?: ReactNode;
  /** T45 (6.3): Copy to clipboard, a PNG of the print area. */
  onCopy?: () => void;
  /** T45 (6.4): Save source, the tab as a `.collide` file. */
  onSaveSource?: () => void;
  /** T45 (6.4): Save as, the formats this tab offers. */
  saveAs?: { formats: readonly SaveFormat[]; onSave: (f: SaveFormat) => void };
}

/** The prototype's words for Save as .collide, now the header's Save source (T45). */
export const SAVE_SOURCE_TIP = "Save source: a Collide file (.collide) with the sources in their own formats plus every shape, bubble, note and order; reopens editable";

/**
 * T50: the icon of a header button that can drop its words: the design system's Icon (the same Lucide mask in
 * currentColor), drawn on an <svg> box so the button reads as "icon" to assistive tech and to the tests.
 */
function HeadIcon({ name, size = 16 }: { name: string; size?: number }) {
  const url = `url("${ICON_URLS[name] ?? ""}")`;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      style={{ display: "inline-block", flex: "none", background: "currentColor", WebkitMask: `${url} center / contain no-repeat`, mask: `${url} center / contain no-repeat` }}
    />
  );
}

/** T45 (6.4): Save as and its menu of formats. */
function SaveAsButton({ formats, onSave }: { formats: readonly SaveFormat[]; onSave: (f: SaveFormat) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !wrap.current?.contains(e.target)) setOpen(false);
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [open]);
  return (
    <span className="saveas" ref={wrap}>
      <button type="button" className="btn hw" aria-label="Save as" aria-haspopup="menu" aria-expanded={open} title="Save as a picture, a PDF or text" onClick={() => setOpen((o) => !o)}>
        <HeadIcon name="file-down" />
        <span className="w">Save as</span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div
          className="samenu"
          role="menu"
          aria-label="Save as"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          {formats.map((f, i) => (
            <button
              key={f}
              type="button"
              role="menuitem"
              autoFocus={i === 0}
              onClick={() => {
                setOpen(false);
                onSave(f);
              }}
            >
              {SAVE_FORMATS[f].label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** T50 (A): the name keeps at least this many CSS px before the header's buttons drop their words. */
export const HEAD_NAME_MIN = 120;

/**
 * T50: true when the header (its own measured width, so open side panels count) is too narrow for the words of
 * Save, Save source, Save as and Copy. Each of those buttons is measured while it shows its words and remembered by
 * its label, so the switch does not depend on the state it is in; a button never seen with words switches back once
 * to be measured.
 */
function useCompactHead(ref: RefObject<HTMLDivElement>) {
  const [compact, setCompact] = useState(false);
  const wordWidths = useRef(new Map<string, number>());
  const compactRef = useRef(compact);
  compactRef.current = compact;
  const measure = useRef(() => {});
  measure.current = () => {
    const el = ref.current;
    // Not there, or not laid out (hidden, or a test without layout): keep what it is.
    if (!el || el.clientWidth === 0) return;
    const cs = getComputedStyle(el);
    const gap = parseFloat(cs.columnGap) || 0;
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const words = !compactRef.current;
    let need = pad + HEAD_NAME_MIN;
    let items = 0;
    let unknown = false;
    for (const c of el.children) {
      if (c.classList.contains("names") || c.classList.contains("grow")) {
        if (c.classList.contains("names")) items++;
        continue;
      }
      if (getComputedStyle(c).display === "none") continue;
      items++;
      const hw = c.classList.contains("hw") ? c : c.querySelector(":scope > .hw");
      const label = hw?.getAttribute("aria-label");
      let w = c.getBoundingClientRect().width;
      if (hw && label) {
        if (words) wordWidths.current.set(label, w);
        else if (wordWidths.current.has(label)) w = wordWidths.current.get(label)!;
        else unknown = true;
      }
      need += w;
    }
    need += gap * Math.max(0, items - 1);
    const next = unknown ? false : el.clientWidth < need;
    if (next !== compactRef.current) {
      compactRef.current = next;
      setCompact(next);
    }
  };
  const observer = useRef<ResizeObserver | null>(null);
  // One observer for the header's life; fonts that finish loading change the words' widths, so measure afresh.
  useEffect(() => {
    const run = () => measure.current();
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    const refonts = () => {
      wordWidths.current.clear();
      run();
    };
    fonts?.addEventListener?.("loadingdone", refonts);
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(run);
      observer.current = ro;
      const el = ref.current;
      if (el) {
        ro.observe(el);
        for (const c of el.children) if (!c.classList.contains("names") && !c.classList.contains("grow")) ro.observe(c);
      }
    }
    return () => {
      fonts?.removeEventListener?.("loadingdone", refonts);
      observer.current?.disconnect();
      observer.current = null;
    };
  }, [ref]);
  // After each render: measure, and watch the header and its items (observe is a no-op for ones already watched).
  useLayoutEffect(() => {
    measure.current();
    const el = ref.current;
    const ro = observer.current;
    if (!el || !ro) return;
    ro.observe(el);
    for (const c of el.children) if (!c.classList.contains("names") && !c.classList.contains("grow")) ro.observe(c);
  });
  return compact;
}

/** The header of the tab in front: what it is, saved or not, Save, Close. T44 (5.2): no collapse button here; collapse is in the sidebar. */
export function WsHead({ kind, name, path, dirty, savedLabel = "Saved", onSave, canSave, onClose, onMenu, extra, tail, onCopy, onSaveSource, saveAs }: HeadProps) {
  const ref = useRef<HTMLDivElement>(null);
  const compact = useCompactHead(ref);
  return (
    <div className="wshead" ref={ref} data-compact={compact ? "true" : "false"}>
      <button type="button" className="btn ghost icon mobile-only" aria-label="Recents" onClick={onMenu}>
        <Icon name="menu" />
      </button>
      <span className="kind">
        <Icon name={tabIcon(kind)} />
      </span>
      <div className="names">
        <span className="name">
          {name}
        </span>
        <span className="path mono">{path}</span>
      </div>
      <span className="grow" />
      {extra}
      <span className={`savedstate${dirty ? " dirty" : ""}`}>
        <span className="d" />
        <span className="lbl">{dirty ? "Unsaved" : savedLabel}</span>
      </span>
      {onSave && (
        <button type="button" className="btn hw" aria-label="Save" data-testid="save-markup" title="Save into Downloads (Ctrl+S)" disabled={!canSave} onClick={onSave}>
          <HeadIcon name="save" />
          <span className="w">Save</span>
        </button>
      )}
      {onSaveSource && (
        <button type="button" className="btn hw" aria-label="Save source" title={SAVE_SOURCE_TIP} onClick={onSaveSource}>
          <HeadIcon name="package" />
          <span className="w">Save source</span>
        </button>
      )}
      {saveAs && <SaveAsButton formats={saveAs.formats} onSave={saveAs.onSave} />}
      {onCopy && (
        <button type="button" className="btn hw" aria-label="Copy to clipboard" title={kind === "markdown" || kind === "pdf" ? "Copy the file to the clipboard, to paste into a chat (Ctrl+Shift+C)" : "Copy to clipboard: a PNG of the print area (Ctrl+Shift+C)"} data-testid="copy-btn" onClick={onCopy}>
          <HeadIcon name="clipboard-copy" />
          <span className="w">Copy</span>
        </button>
      )}
      {tail}
      <button type="button" className="btn" title="Close this tab (Ctrl+W)" onClick={onClose}>
        <Icon name="x" />
        <span>Close</span>
      </button>
    </div>
  );
}

export function CollapseButton({ collapsed, onCollapse, small }: { collapsed: boolean; onCollapse: () => void; small?: boolean }) {
  return (
    <button
      type="button"
      className={small ? "btn ghost icon small" : "btn icon"}
      title={collapsed ? "Expand: back to the full app" : "Collapse to the compact view"}
      aria-label={collapsed ? "Expand window" : "Collapse window"}
      aria-pressed={collapsed}
      onClick={onCollapse}
    >
      <Icon name={collapsed ? "maximize-2" : "minimize-2"} size={small ? 14 : 16} />
    </button>
  );
}

/** Home: a blank canvas. */
export function Blank({ onNewSnip, onOpenFile, onMenu }: { onNewSnip: () => void; onOpenFile: () => void; onMenu: () => void }) {
  return (
    <div className="blank" data-testid="canvas">
      <button type="button" className="btn icon mobile-only menu" aria-label="Recents" onClick={onMenu}>
        <Icon name="menu" />
      </button>
      <div className="in">
        <Logo />
        <b>Blank canvas</b>
        <span>New snip (Ctrl+Alt+S), open an image, or open a snip or a zip file from Recents. It fits to this canvas.</span>
        <div className="btnrow centre">
          <button type="button" className="btn primary" onClick={onNewSnip}>
            <Icon name="scissors" />
            New snip
          </button>
          <button type="button" className="btn" data-testid="open-file" onClick={onOpenFile}>
            <Icon name="file-up" />
            Open file
          </button>
        </div>
      </div>
    </div>
  );
}

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The splash banner: the prototype's block pattern (dots in Aura), drawn in the theme's ink with a few sparks. */
function Banner({ seed, themeKey }: { seed: number; themeKey: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const r = cv?.getBoundingClientRect();
    if (!cv || !r || !r.width) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(r.width * dpr);
    cv.height = Math.round(r.height * dpr);
    const ink = cssVar("--banner-ink");
    const spark = cssVar("--banner-spark");
    const ghost = cssVar("--canvas-dot");
    const aura = document.documentElement.dataset.appTheme === "aura";
    ctx.clearRect(0, 0, cv.width, cv.height);
    let x = seed * 9301 + 49297;
    const rnd = () => (x = (x * 9301 + 49297) % 233280) / 233280;
    const cell = Math.round((aura ? 7 : 5) * dpr);
    const cols = Math.ceil(cv.width / cell);
    const rows = Math.ceil(cv.height / cell);
    const solid = Math.floor(rows * 0.5);
    const top = Math.round(solid * 0.92);
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, cv.width, top * cell);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (j < top) {
          rnd();
          continue;
        }
        const wave = Math.sin((i / cols) * 6.28 * 1.5 + seed) * rows * 0.05;
        const depth = (j - solid - wave) / (rows - solid);
        const p = j < solid + wave ? 1 : Math.max(0, 1 - depth * 1.25) ** 2.2;
        const v = rnd();
        if (v < p) {
          ctx.fillStyle = j > solid + wave && v < p * 0.03 ? spark : ink;
          if (aura) {
            ctx.beginPath();
            ctx.arc(i * cell + cell / 2, j * cell + cell / 2, cell * 0.42, 0, 6.283);
            ctx.fill();
          } else ctx.fillRect(i * cell, j * cell, cell, cell);
        } else if (aura && ghost && v < p + 0.18) {
          ctx.fillStyle = ghost;
          ctx.beginPath();
          ctx.arc(i * cell + cell / 2, j * cell + cell / 2, cell * 0.16, 0, 6.283);
          ctx.fill();
        }
      }
    }
  }, [seed, themeKey]);
  return <canvas ref={ref} className="banner" />;
}

export interface SplashButton {
  label: string;
  variant?: "primary" | "danger" | "ghost";
  icon?: string;
  /** Has the cursor when the splash opens. */
  autoFocus?: boolean;
  onClick: () => void;
}

interface SplashProps {
  title: string;
  body: string;
  hint: string;
  buttons: SplashButton[];
  /** The amber "changed" dot beside the logo (the close splash). */
  changed?: boolean;
  seed: number;
  themeKey: string;
  /** Enter, when the cursor is not on a button. */
  onEnter: () => void;
  /** Esc. */
  onCancel: () => void;
}

/** Ask first, on a splash over the whole window. Esc cancels, Enter takes the named action, Tab stays inside. */
export function Splash({ title, body, hint, buttons, changed, seed, themeKey, onEnter, onCancel }: SplashProps) {
  const card = useRef<HTMLDivElement>(null);
  const live = useRef({ onEnter, onCancel });
  live.current = { onEnter, onCancel };
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    (el.querySelector<HTMLElement>("[data-autofocus]") ?? el).focus();
  }, []);
  useEffect(() => {
    // Capture phase, and nothing gets past: the editor underneath must not hear Delete, tool keys or Ctrl+Z.
    const key = (e: KeyboardEvent) => {
      e.stopPropagation();
      const onButton = e.target instanceof HTMLElement && !!e.target.closest("button");
      if (e.key === "Escape") {
        e.preventDefault();
        live.current.onCancel();
      } else if (e.key === "Enter" && !onButton) {
        e.preventDefault();
        live.current.onEnter();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const b = [...(card.current?.querySelectorAll<HTMLElement>("button") ?? [])];
        const i = b.indexOf(document.activeElement as HTMLElement);
        b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length]?.focus();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <div className="splash">
      <div ref={card} className="splashcard" role="alertdialog" aria-modal="true" aria-labelledby="splash-title" aria-describedby="splash-body" tabIndex={-1}>
        <Banner seed={seed} themeKey={themeKey} />
        <div className="sin">
          <Logo />
          {changed && <span className="sdot changed big" />}
          <h2 id="splash-title">{title}</h2>
          <p id="splash-body">{body}</p>
          <div className="btnrow">
            {buttons.map((b) => (
              <button key={b.label} type="button" className={`btn${b.variant ? ` ${b.variant}` : ""}`} data-autofocus={b.autoFocus ? "" : undefined} onClick={b.onClick}>
                {b.icon && <Icon name={b.icon} />}
                {b.label}
              </button>
            ))}
          </div>
          <span className="hint">{hint}</span>
        </div>
      </div>
    </div>
  );
}

export interface Notice {
  tone: "error" | "success";
  title: string;
  description: string;
}

/** Bottom centre: a short hint (what New snip is about to do) and the outcome of the last action. */
export function Toasts({ hint, notice, onDismiss }: { hint: string | null; notice: Notice | null; onDismiss: () => void }) {
  if (!hint && !notice) return null;
  return (
    <div className="toasts">
      {hint && (
        <div className="toast" role="status" data-testid="toast">
          {hint}
        </div>
      )}
      {notice && (
        <div className={`toast${notice.tone === "error" ? " error" : ""}`} role={notice.tone === "error" ? "alert" : "status"} data-testid="notice">
          <span className="txt">
            <b>{notice.title}</b>
            {notice.description ? ` · ${notice.description}` : ""}
          </span>
          <button type="button" className="tx" aria-label="Dismiss" onClick={onDismiss}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

const SECTIONS = [
  ["storage", "Storage"],
  ["mode", "This computer"],
  ["links", "Open from other computers"],
  ["access", "Access password"],
  ["updates", "Updates"],
] as const;

interface SettingsProps {
  saved: Settings;
  onSave: (s: Settings) => void;
  onDirty: (dirty: boolean) => void;
  notify: (text: string) => void;
  head: (save: { onSave: () => void; canSave: boolean }) => ReactNode;
  /** The password typed this session. Never stored: there is no server to ask for it yet. */
  password: string;
  onPassword: (p: string) => void;
  /** RUN3 T36: the storage folder's real numbers in the desktop app; absent in a browser, where Storage is a display only. */
  storage?: StorageInfo | null;
}

/** A size for people: 0 B, 812 B, 14.2 KB, 3.1 MB, 1.25 GB. */
export function formatBytes(bytes: number): string {
  if (!(bytes > 0)) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  return u === 0 ? `${n} B` : `${n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)} ${units[u]}`;
}

/**
 * Settings: storage, this computer, links, access password. Storage is real in the desktop app (RUN3 T36: the folder,
 * its size and item count, keep the newest N); the rest is the layout only until the network server comes.
 */
export function SettingsTab({ saved, onSave, onDirty, notify, head, password, onPassword, storage }: SettingsProps) {
  const [draft, setDraft] = useState(saved);
  const dirty = draft.keep !== saved.keep || draft.mode !== saved.mode || draft.server !== saved.server;
  const live = useRef({ onDirty, onSave, draft, dirty });
  live.current = { onDirty, onSave, draft, dirty };
  useEffect(() => {
    live.current.onDirty(dirty);
  }, [dirty]);
  const save = () => {
    if (live.current.dirty) live.current.onSave(live.current.draft);
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const set = (patch: Partial<Settings>) => setDraft((d) => ({ ...d, ...patch }));
  const body = useRef<HTMLDivElement>(null);
  const goto = (id: string) => body.current?.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  return (
    <div className="wsfill">
      {head({ onSave: save, canSave: dirty })}
      <div className="wsbody">
        <div className="settings" ref={body}>
          <section className="card" data-section="storage" aria-labelledby="set-storage">
            <h3 id="set-storage">
              <Icon name="folder" size={14} />
              Storage
            </h3>
            {storage ? (
              <>
                <span>
                  Saved snips and Collide files (snips, Markdown pages and their callouts) are stored on this PC, the server: <code data-testid="storage-folder">{storage.folder}</code>
                </span>
                <span className="hint" data-testid="storage-usage">
                  {storage.items} {storage.items === 1 ? "item" : "items"} · {formatBytes(storage.bytes)} used
                </span>
              </>
            ) : (
              <span>
                Snips, markups, zip files and Markdown callouts are stored on the server PC: <code>%APPDATA%\Collide\</code> (A).
              </span>
            )}
            <label className="field">
              <span className="hint">Delete the oldest automatically after this many files</span>
              <input type="number" min={1} value={draft.keep} placeholder="[number of files]" onChange={(e) => set({ keep: e.target.value.replace(/\D/g, "") })} />
            </label>
            {storage && (
              <span className="hint" data-testid="storage-keep">
                {storage.keep === null
                  ? "Off: every file is kept."
                  : `On: after each save, items past the newest ${storage.keep} are deleted, oldest first. An item open in a tab is never deleted.`}
              </span>
            )}
            <span className="hint">On a Connected PC, new work is held only until it reaches the server, then the local copy is removed.</span>
          </section>
          <section className="card" data-section="mode" aria-labelledby="set-mode">
            <h3 id="set-mode">
              <Icon name="server" size={14} />
              This computer
            </h3>
            <label className="radio">
              <input type="radio" name="collide-mode" checked={draft.mode === "server"} onChange={() => set({ mode: "server" })} /> <b>Server</b>
              <span className="hint">stores the snips, markups and zips</span>
            </label>
            <label className="radio">
              <input type="radio" name="collide-mode" checked={draft.mode === "client"} onChange={() => set({ mode: "client" })} /> <b>Connected</b>
              <span className="hint">opens the server PC's Collide; capture and Copy stay on this PC</span>
            </label>
            <div className="btnrow">
              <button
                type="button"
                className={`btn${saved.mode === "client" ? " primary" : ""}`}
                aria-pressed={saved.mode === "client"}
                title={saved.mode === "client" ? "Connected mode is on: click to turn it off" : "Turn Connected mode on: the Connected light shows at top left"}
                onClick={() => {
                  // T44 (5.1, A): applies at once; the Server / Connected choice below follows it.
                  const mode = saved.mode === "client" ? "server" : "client";
                  onSave({ ...saved, mode });
                  set({ mode });
                }}
              >
                <Icon name="globe" size={14} />
                Enable Connected mode
              </button>
            </div>
            {draft.mode === "client" && (
              <label className="field">
                <span className="hint">Server address</span>
                <input type="text" value={draft.server} placeholder="[server address]:3500" onChange={(e) => set({ server: e.target.value })} />
              </label>
            )}
            <div className="btnrow">
              <button type="button" className="btn" onClick={() => notify("Test connection needs the Collide server, which is not built yet")}>
                Test connection
              </button>
              <button type="button" className="btn primary" onClick={() => notify("Save and restart needs the Collide server, which is not built yet")}>
                Save and restart
              </button>
            </div>
            <span className="hint">
              {draft.mode === "client"
                ? `Connected to ${draft.server || "[server address]"}.`
                : "Running as the server. On the other computer, choose Connected and enter an address from Open from other computers."}{" "}
              Closing the window hides Collide to the tray so other computers stay connected.
            </span>
          </section>
          <section className="card" data-section="links" aria-labelledby="set-links">
            <h3 id="set-links">
              <Icon name="globe" size={14} />
              Open from other computers
            </h3>
            <div>
              <code>http://[this PC's network address]:3500</code>
            </div>
            <div>
              <code>http://[Tailscale address]:3500</code>
            </div>
            <div className="btnrow">
              <button type="button" className="btn" onClick={() => notify("The network link needs the Collide server, which is not built yet")}>
                <Icon name="copy" size={14} />
                Copy network link
              </button>
            </div>
            <span className="hint">Phones and browsers can open the link too (no screen capture).</span>
          </section>
          <section className="card" data-section="access" aria-labelledby="set-access">
            <h3 id="set-access">
              <Icon name="key" size={14} />
              Access password
            </h3>
            <label className="field">
              <span className="hint">Optional. Other computers, phones and browsers ask for it once.</span>
              <input type="password" value={password} placeholder="No password" autoComplete="off" onChange={(e) => onPassword(e.target.value)} />
            </label>
          </section>
          <UpdatesCard />
        </div>
        <aside className="numbered" aria-label="Sections">
          <div className="head">
            <span className="label">Sections · {SECTIONS.length}</span>
          </div>
          <div className="list">
            {SECTIONS.map(([id, title], i) => (
              <button key={id} type="button" className="el" onClick={() => goto(id)}>
                <span className="num">{i + 1}</span>
                <span className="txt">{title}</span>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

export interface FileDoc {
  name: string;
  /** `<zip name>/folder/file` */
  path: string;
  type: "md" | "image" | "code";
  text: string;
}

/** A file from a zip. Read only for now: the Markdown editor and the image tab come with the Zip editor. */
export function FileTab({ doc, kind, head }: { doc: FileDoc; kind: TabKind; head: ReactNode }) {
  const markdown = kind === "markdown";
  return (
    <div className="wsfill">
      {head}
      <div className="filenote" role="toolbar" aria-label={markdown ? "Markdown tools" : "File tools"}>
        <span className="hint mono">Read only: {markdown ? "the Markdown editor is not built yet." : "this kind of file cannot be edited yet."}</span>
      </div>
      {doc.type === "image" ? (
        <div className="blank">
          <div className="in">
            <Icon name="image" size={24} />
            <b>{doc.name}</b>
            <span>The picture is inside the zip file. Opening zip files from disk is not built yet.</span>
          </div>
        </div>
      ) : (
        <pre className="filetext" tabIndex={0}>
          {doc.text}
        </pre>
      )}
      <div className="statusbar">
        <span>{markdown ? "Markdown" : doc.type === "image" ? "Image" : "Text"}</span>
        <span>{doc.type === "image" ? "" : `${doc.text.split("\n").length} lines`}</span>
      </div>
    </div>
  );
}
