// SPDX-License-Identifier: AGPL-3.0-only
// T1: the Jolt window frame from the prototype (design/prototype/index.html, README "Prototype layout"), no behaviour yet.
// Title bar: the mark and "Jolt", the folder tabs (one: Shared) and +, Appearance on the right.
// Address bar: round Back, Forward, Up and Refresh, the folder tile, the folder name over its monospace path with the
// location suffix, the round search box. Columns, left to right: Open | folder sidebar | files | Clipboard; Open and
// Clipboard collapse to 44 px strips with their icon and vertical name. Status bar: text only.
// The read-only test hook window.__jolt.state() (refState.ts, reference/HOOK.md).
// T2: the Netting status pill in the status bar (connected / connecting / unreachable, netting.ts) and the unreachable
// state of SPEC J2: Shared and Other devices greyed and marked offline, the location suffix "offline"; This PC stays usable.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, JoltMark } from "../ds";
import { AURA_GROUNDS, applyTheme, groundName, loadPrefs, savePref, type AuraGround, type Prefs, type Theme } from "./prefs";
import { CONNECTING, type NettingSource, type NettingState } from "./netting";
import { computedAccent, installHook, type FolderTab, type ShellSnapshot } from "./refState";

/** T1: one folder tab, Shared at the root of Netting (A: T3 adds tabs, paths and their history). */
export const DEFAULT_TABS: readonly FolderTab[] = [{ id: "tab-1", title: "Shared", path: "netting://shared/" }];

const THEME_BUTTONS: { theme: Theme; name: string }[] = [
  { theme: "system", name: "System" },
  { theme: "light", name: "Light" },
  { theme: "dark", name: "Dark" },
  { theme: "aura", name: "Aura" },
];

/** The Netting state from `source` (none: "connecting" for good, e.g. the unit tests that do not pass one). */
function useNetting(source: NettingSource | undefined): NettingState {
  const [s, setS] = useState<NettingState>(CONNECTING);
  useEffect(() => {
    if (!source) return;
    let live = true;
    // Subscribe first, so no change between the two is lost.
    const off = source.onStatus((n) => live && setS({ state: n.state, coreReachable: n.coreReachable }));
    source.status().then(
      (n) => live && setS({ state: n.state, coreReachable: n.coreReachable }),
      () => undefined,
    );
    return () => {
      live = false;
      off();
    };
  }, [source]);
  return s;
}

export interface ShellProps {
  /** T2: where the Netting state comes from (App passes netting.ts defaultNettingSource()). */
  netting?: NettingSource;
}

export function Shell({ netting: nettingSource }: ShellProps = {}) {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [openCollapsed, setOpenCollapsed] = useState(false);
  const [clipboardCollapsed, setClipboardCollapsed] = useState(false);
  const [tabs] = useState<readonly FolderTab[]>(DEFAULT_TABS);
  const [activeTab] = useState(0);
  const [appearance, setAppearance] = useState(false);
  const netting = useNetting(nettingSource).state;
  const offline = netting === "unreachable";

  // The theme on <html>, and again when the computer's own light/dark setting changes ("system").
  useEffect(() => {
    applyTheme(prefs.theme, prefs.aura);
    if (prefs.theme !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(prefs.theme, prefs.aura);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [prefs.theme, prefs.aura]);

  // The hook reads the latest render through a ref, so it never holds an old state.
  const snap = useRef<ShellSnapshot | null>(null);
  snap.current = { theme: prefs.theme, aura: prefs.aura, accent: null, openCollapsed, clipboardCollapsed, tabs, activeTab, netting };
  useEffect(() => installHook(() => ({ ...snap.current!, accent: computedAccent() })), []);

  const setTheme = useCallback((theme: Theme) => {
    savePref("theme", theme);
    setPrefs((p) => ({ ...p, theme }));
  }, []);
  const setAura = useCallback((aura: AuraGround) => {
    savePref("aura", aura);
    savePref("theme", "aura");
    setPrefs({ theme: "aura", aura });
  }, []);

  const front = tabs[activeTab];
  return (
    <div className="app">
      <header className="titlebar" data-testid="titlebar">
        <span className="brand">
          <span className="markwrap">
            <JoltMark size={22} />
          </span>
          <b className="word">Jolt</b>
        </span>
        <div className="ftabs" role="tablist" aria-label="Open folders">
          {tabs.map((t, i) => (
            <div key={t.id} className="ftab" role="tab" data-testid="folder-tab" aria-selected={i === activeTab} title={t.path} tabIndex={i === activeTab ? 0 : -1}>
              <Icon name="folder" size={15} className="ftabicon" />
              <span className="ftabname">{t.title}</span>
            </div>
          ))}
          <button type="button" className="newtab" data-testid="new-tab" aria-label="New tab" title="New tab">
            <Icon name="plus" size={16} />
          </button>
        </div>
        <Appearance open={appearance} onOpen={setAppearance} prefs={prefs} onTheme={setTheme} onAura={setAura} />
      </header>

      <div className="addr">
        <button type="button" className="round" aria-label="Back" title="Back" disabled>
          <Icon name="arrow-left" size={17} />
        </button>
        <button type="button" className="round" aria-label="Forward" title="Forward" disabled>
          <Icon name="arrow-right" size={17} />
        </button>
        <button type="button" className="round" aria-label="Up one level" title="Up one level" disabled>
          <Icon name="arrow-up" size={17} />
        </button>
        <button type="button" className="round" aria-label="Refresh" title="Refresh">
          <Icon name="refresh-cw" size={16} />
        </button>
        <span className="atile" aria-hidden="true">
          <Icon name="folder" size={16} />
        </span>
        <div className="astack">
          <b className="aname">{front?.title}</b>
          <span className="apath">
            {front?.path}
            <i className="aloc">
              {" · "}
              <span data-testid="location-suffix" data-offline={offline}>
                {offline ? "offline" : "Netting"}
              </span>
            </i>
          </span>
        </div>
        <span className="grow" />
        <label className="srch">
          <input aria-label="Search" />
          <Icon name="search" size={14} />
        </label>
      </div>

      <div className="cols">
        <Pane col="open" name="Open" icon="eye" collapsed={openCollapsed} onToggle={() => setOpenCollapsed((c) => !c)}>
          <div className="canvas">
            <p className="hint">Select a file to see its last save here.</p>
          </div>
        </Pane>
        <aside className="side" data-col="sidebar" data-testid="col-sidebar" aria-label="Folders">
          <SideSection testId="sidebar-shared" label="Shared · Netting" offline={offline} empty="T3 lists the Shared folders here." />
          <SideSection testId="sidebar-pc" label="This PC" offline={false} empty="T3 lists this PC's folders here." />
          <SideSection testId="sidebar-devices" label="Other devices" offline={offline} empty="T3 lists the other devices here." />
        </aside>
        <section className="files" data-col="files" data-testid="col-files" aria-label="Files">
          <p className="hint placeholder">This folder is empty.</p>
        </section>
        <Pane col="clipboard" name="Clipboard" icon="clipboard" collapsed={clipboardCollapsed} onToggle={() => setClipboardCollapsed((c) => !c)}>
          <p className="hint placeholder">No clips yet.</p>
        </Pane>
      </div>

      <footer className="statusbar" data-testid="statusbar">
        <span>0 items</span>
        <span className="grow" />
        <span className="net">Netting host [netting-host] · tailnet [tailnet]</span>
        <span className="pill" data-testid="netting-pill" data-state={netting} role="status" aria-label={`Netting ${netting}`}>
          {netting}
        </span>
      </footer>
    </div>
  );
}

interface SideSectionProps {
  testId: string;
  label: string;
  /** SPEC J2: Netting unreachable. Greyed and marked offline; what was last listed stays, never shown as current. */
  offline: boolean;
  empty: string;
}

/** A sidebar section (prototype: Shared · Netting, This PC, Other devices). T3 fills the folders. */
function SideSection({ testId, label, offline, empty }: SideSectionProps) {
  return (
    <section className="ssec" data-testid={testId} data-offline={offline} aria-disabled={offline || undefined} aria-label={label}>
      <div className="shd">
        <span className="shl">{label}</span>
        {offline && <small className="soff">offline</small>}
      </div>
      <p className="hint placeholder">{empty}</p>
    </section>
  );
}

interface PaneProps {
  col: "open" | "clipboard";
  name: string;
  icon: string;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** Open or Clipboard: a header with its name and the collapse button; collapsed, a 44 px strip with the icon and the
 *  name written vertically. */
function Pane({ col, name, icon, collapsed, onToggle, children }: PaneProps) {
  const label = `${collapsed ? "Expand" : "Collapse"} ${name}`;
  return (
    <aside className={`pane ${col}${collapsed ? " col" : ""}`} data-col={col} data-testid={`col-${col}`} aria-label={name}>
      <div className="phead">
        {collapsed && <Icon name={icon} size={16} className="picon" />}
        <b className="ptl">{name}</b>
        <button type="button" className="pcol" data-testid={`collapse-${col}`} aria-expanded={!collapsed} aria-label={label} title={label} onClick={onToggle}>
          <Icon name={col === "open" ? "panel-left" : "panel-right"} size={16} />
        </button>
      </div>
      {!collapsed && <div className="pbody">{children}</div>}
    </aside>
  );
}

interface AppearanceProps {
  open: boolean;
  onOpen: (open: boolean) => void;
  prefs: Prefs;
  onTheme: (t: Theme) => void;
  onAura: (g: AuraGround) => void;
}

/** Settings → Appearance (as Collide's): System, Light, Dark, Aura and the Aura grounds. Closes on Escape or a click outside. */
function Appearance({ open, onOpen, prefs, onTheme, onAura }: AppearanceProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target)) onOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpen(false);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [open, onOpen]);
  return (
    <div className="appear" ref={box}>
      <button type="button" className="round ghost" aria-label="Appearance" title="Appearance" aria-expanded={open} onClick={() => onOpen(!open)}>
        <Icon name="palette" size={16} />
      </button>
      {open && (
        <div className="pop" role="dialog" aria-label="Appearance">
          <b className="poptitle">Appearance</b>
          <div className="seg" role="group" aria-label="Theme">
            {THEME_BUTTONS.map((b) => (
              <button key={b.theme} type="button" aria-pressed={prefs.theme === b.theme} onClick={() => onTheme(b.theme)}>
                {b.name}
              </button>
            ))}
          </div>
          <span className="hint">Aura ground</span>
          <div className="swatches">
            {AURA_GROUNDS.map((g) => (
              <button key={g} type="button" className="sw" data-aura-theme={g} title={groundName(g)} aria-label={groundName(g)} aria-pressed={prefs.theme === "aura" && prefs.aura === g} onClick={() => onAura(g)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
