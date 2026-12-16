// SPDX-License-Identifier: AGPL-3.0-only
// T1: the Jolt window frame from the prototype (design/prototype/index.html, README "Prototype layout"), no behaviour yet.
// Title bar: the mark and "Jolt", the folder tabs (one: Shared) and +, Appearance on the right.
// Address bar: round Back, Forward, Up and Refresh, the folder tile, the folder name over its monospace path with the
// location suffix, the round search box. Columns, left to right: Open | folder sidebar | files | Clipboard; Open and
// Clipboard collapse to 44 px strips with their icon and vertical name. Status bar: text only.
// The read-only test hook window.__jolt.state() (refState.ts, reference/HOOK.md).
// T2: the Netting status pill in the status bar (connected / connecting / unreachable, netting.ts) and the unreachable
// state of SPEC J2: Shared and Other devices greyed and marked offline, the location suffix "offline"; This PC stays usable.
// R2-7: the status bar's Netting text `net-status` (offlineSwitch.ts netStatusText) and, in demo runs only, the "Netting
// offline" switch beside the pill (test/R2-7-CONTRACT.md).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon, JoltMark } from "../ds";
import { AURA_GROUNDS, THEME_BUTTONS, applyTheme, groundName, loadPrefs, savePref, type AuraGround, type Prefs, type Theme } from "./prefs";
import { CONNECTING, defaultCoreControl, type NettingSource, type NettingState } from "./netting";
import { netStatusText, type CoreControl } from "./offlineSwitch";
import { showDemoBadge } from "./demo";
import { computedAccent, installHook, type FolderTab, type ShellSnapshot } from "./refState";
import type { ExplorerSource } from "../explorer/source";
import { useExplorer } from "../explorer/useExplorer";
import type { ClipSource } from "../clipboard/source";
import { ClearDialog, ClipboardPanel } from "../clipboard/ui";
import { useClipLimits } from "../clipboard/limits";
import type { PinSource } from "../clipboard/pinSource";
import { useClipboard } from "../clipboard/useClipboard";
import type { HostAppsSource } from "../picker/hostApps";
import { ApprovalPrompt, useApprovals } from "../picker/Approval";
import type { RequestSource } from "../picker/requests";
import { RequestBar } from "../picker/RequestBar";
import { useRequests } from "../picker/useRequests";
import type { Item } from "../contract";
import { SAVE_FOLDER } from "../clipboard/saveName";
import { SettingsView } from "../settings/Settings";
import type { SettingsSource } from "../settings/source";
import { AddressBar, ArchiveNote, AskDialog, ConflictDialog, FileList, FolderTabs, MoveDialog, NameDialog, OpenView, Sidebar, StatusText, Toasts, Toolbar, TrashDialog } from "../explorer/ui";

/** T1: one folder tab, Shared at the root of Netting (A: T3 adds tabs, paths and their history). */
export const DEFAULT_TABS: readonly FolderTab[] = [{ id: "tab-1", title: "Shared", path: "netting://shared/" }];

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
  /** T3: where the explorer gets Shared from (App passes the Electron bridge or the browser build's Agent client). */
  explorer?: ExplorerSource;
  /** T6: where the Clipboard panel gets the clip history from (App passes the bridge or the browser build's Agent). */
  clipboard?: ClipSource;
  /** T7: pins and other PCs' clips (App passes the bridge or the browser build's Agent). */
  pins?: PinSource;
  /** T8: host apps' registrations (the approval prompt) and `open` requests. */
  hostApps?: HostAppsSource;
  /** T9: where Settings reads and saves (App passes the bridge or localStorage + the browser build's Agent). */
  settings?: SettingsSource;
  /** R2-2: host apps' pick requests (a request tab each). */
  requests?: RequestSource;
  /** R2-7: the "Netting offline" demo switch's control: undefined = detect (netting.ts defaultCoreControl), null = never,
   *  an object = show the switch with it. */
  coreControl?: CoreControl | null;
}

/** R2-7: the demo control to use (detected once when `given` is undefined) and whether the core is held offline now
 *  (null until known). The state is read from the control on load, never stored. */
function useOfflineSwitch(given: CoreControl | null | undefined) {
  const [control, setControl] = useState<CoreControl | null>(given ?? null);
  const [held, setHeld] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (given !== undefined) {
      setControl(given);
      return;
    }
    let live = true;
    defaultCoreControl().then(
      (c) => live && setControl(c),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [given]);
  useEffect(() => {
    setHeld(null);
    if (!control) return;
    let live = true;
    control.online().then(
      (on) => live && setHeld(!on),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [control]);
  const set = useCallback(
    async (offline: boolean) => {
      if (!control) return;
      setBusy(true);
      // Shown at once (a checkbox must change on click), then set to what the control answers.
      setHeld(offline);
      try {
        setHeld(!(await control.setOnline(!offline)));
      } catch {
        // The switch shows the real state: read it again (unchanged if that fails too).
        try {
          setHeld(!(await control.online()));
        } catch {
          /* keep the last known state */
        }
      } finally {
        setBusy(false);
      }
    },
    [control],
  );
  return { shown: !!control, held: held === true, busy, set };
}

export function Shell({ netting: nettingSource, explorer: explorerSource, clipboard: clipSource, pins: pinSource, hostApps, settings: settingsSource, requests: requestSource, coreControl }: ShellProps = {}) {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [openCollapsed, setOpenCollapsed] = useState(false);
  const [clipboardCollapsed, setClipboardCollapsed] = useState(false);
  const [appearance, setAppearance] = useState(false);
  // T9: the Settings view in place of the address bar and the columns (their state lives on in the hooks below).
  const [settingsOpen, setSettingsOpen] = useState(false);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const netting = useNetting(nettingSource).state;
  const offSwitch = useOfflineSwitch(coreControl);
  // R2-2: a request tab closed with its ✕ cancels its request (useRequests below).
  const tabClosed = useRef<(id: string) => void>(() => undefined);
  const x = useExplorer(explorerSource, netting, { onRequestTabClosed: (id) => tabClosed.current(id) });
  const sideOf = x.sideOf;
  const archiveOpen = x.opensAsArchive;
  const sendable = useCallback((i: Item) => {
    const side = sideOf(i.path);
    return (side === "shared" || side === "pc") && !archiveOpen(i) && !/\.(jolt|zip)\//i.test(i.path);
  }, [sideOf, archiveOpen]);
  // R2-3: where Save here would write (the folder on screen) and whether it may.
  const shownPath = x.shownPath;
  const shownSide = x.shownSide;
  const archiveShown = x.archive !== null || /\.(jolt|zip)(\/|$)/i.test(shownPath);
  const saveWhere = useMemo(() => ({ loc: shownPath, side: shownSide, archive: archiveShown, connected: netting === "connected" }), [shownPath, shownSide, archiveShown, netting]);
  const sharedApi = x.api;
  const ensureInbox = useCallback(async () => {
    try {
      await sharedApi.list(SAVE_FOLDER);
      return true;
    } catch {
      await sharedApi.mkdir(SAVE_FOLDER);
      return true;
    }
  }, [sharedApi]);
  const requests = useRequests(requestSource, x, sendable, saveWhere, ensureInbox);
  tabClosed.current = requests.tabClosed;
  const req = requests.view;
  // A save tab has no Open in <Host> and dims nothing (R2-3): only a pick's view reaches the files, Open and the clips.
  const pickReq = req && !req.save ? req : null;
  const refreshDevices = x.refreshDevices;
  const c = useClipboard({ source: clipSource, pins: pinSource, devices: x.otherDevices, api: x.api, netting, names: x.names, refreshDevices: useCallback(() => void refreshDevices(), [refreshDevices]), say: x.say, warn: x.warn });
  // R2-5: the footer note's limits: read at start, on a stream (re)open, when Netting connects and after Settings saved.
  const readLimits = useMemo(() => (settingsSource?.clipLimits ? () => settingsSource.clipLimits!() : undefined), [settingsSource]);
  const onLimitsReopen = useMemo(() => (clipSource?.onReopen ? (cb: () => void) => clipSource.onReopen!(cb) : undefined), [clipSource]);
  const clipLimits = useClipLimits({ read: readLimits, onReopen: onLimitsReopen, connected: netting === "connected" });
  const refreshLimits = clipLimits.refresh;
  const settingsForView = useMemo(
    () =>
      settingsSource && {
        ...settingsSource,
        save: async (next: Parameters<typeof settingsSource.save>[0]) => {
          // Read the limits back only after a Save that went through (a failed Save changed nothing).
          const saved = await settingsSource.save(next);
          refreshLimits();
          return saved;
        },
      },
    [settingsSource, refreshLimits],
  );
  const tabs: readonly FolderTab[] = x.tabs;
  const activeTab = x.activeTab;
  const approvals = useApprovals(hostApps);
  const dialogOpen = !!(settingsOpen || x.nameBox || x.moveBox || x.trashBox || x.conflict || x.ask || appearance || c.confirmClear || approvals.current);

  // T8: a host app's `open`: the item's folder in front with the item selected (Shared items; Local comes with T4).
  const revealItem = x.revealItem;
  useEffect(() => {
    if (!hostApps) return;
    return hostApps.onOpen((item) => {
      if (item.scope === "shared") revealItem(item.path);
      window.focus();
    });
  }, [hostApps, revealItem]);

  // Delete and F2 on the selection (not while typing or while a dialog is open; never while offline: the actions check).
  const keys = useRef({ x, dialogOpen });
  keys.current = { x, dialogOpen };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (keys.current.dialogOpen || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) return;
      const ex = keys.current.x;
      if (e.key === "Delete" && ex.can.delete) {
        e.preventDefault();
        void ex.deleteSelected();
      } else if (e.key === "F2" && ex.can.rename) {
        e.preventDefault();
        ex.startRename();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
  snap.current = {
    theme: prefs.theme,
    aura: prefs.aura,
    accent: null,
    openCollapsed,
    clipboardCollapsed,
    tabs,
    activeTab,
    netting,
    explorer: {
      activePath: x.activePath,
      selection: x.selection,
      view: x.view,
      frequent: x.frequent.map((f) => ({ name: f.name, path: f.key, pinned: f.pinned })),
      history: x.history.map((h) => ({ name: h.name, path: h.key })),
      keyfileLog: x.keyfileLog,
      archive: x.archive,
    },
    clips: { count: c.count, filter: c.filters.type },
    pins: c.pinsState,
    request: req ? { id: req.req.requestId, host: req.req.hostApp, mode: req.req.mode, accepts: [...req.req.accept] } : null,
  };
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

  // T10: the demo build's badge (src/shell/demo.ts); fixed for the page's life.
  const [demoBadge] = useState(() => showDemoBadge(window.location.search, "jolt" in window));

  return (
    <div className="app">
      <header className="titlebar" data-testid="titlebar">
        <span className="brand">
          <span className="markwrap">
            <JoltMark size={22} />
          </span>
          <b className="word">Jolt</b>
          {demoBadge && (
            <span className="demo-badge" data-testid="demo-badge" title="This demo build runs on made-up devices and files, not on Netting.">
              Demo data
            </span>
          )}
        </span>
        <FolderTabs x={x} />
        <Appearance open={appearance} onOpen={setAppearance} prefs={prefs} onTheme={setTheme} onAura={setAura} />
        <button type="button" className="round ghost setbtn" data-testid="open-settings" aria-label="Settings" title="Settings" aria-pressed={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>
          <Icon name="settings" size={16} />
        </button>
      </header>

      {!settingsOpen && <AddressBar x={x} />}
      {!settingsOpen && req && <RequestBar r={req} selected={x.selectedItems} />}

      <div className="cols">
        {/* T9: Settings takes the place of Open, the sidebar and the files (kept mounted, hidden); Clipboard stays. */}
        {settingsOpen && <SettingsView source={settingsForView} netting={netting} prefs={prefs} onTheme={setTheme} onAura={setAura} onClose={closeSettings} />}
        <div className="explore" hidden={settingsOpen}>
          <Pane col="open" name="Open" icon="eye" collapsed={openCollapsed} onToggle={() => setOpenCollapsed((c) => !c)}>
            <OpenView x={x} req={pickReq} />
          </Pane>
          <Sidebar x={x} />
          <section className="files" data-col="files" data-testid="col-files" aria-label="Files" data-stale={x.stale}>
            <Toolbar x={x} />
            <ArchiveNote x={x} />
            {x.staleText && (
              <p className="stale" data-testid="stale-banner" role="note">
                {x.staleText}
              </p>
            )}
            <FileList x={x} req={pickReq} />
          </section>
        </div>
        <Pane col="clipboard" name="Clipboard" icon="clipboard" collapsed={clipboardCollapsed} onToggle={() => setClipboardCollapsed((v) => !v)}>
          <ClipboardPanel c={c} devices={syncDevices(x.names)} openIn={pickReq ? { host: pickReq.host, action: pickReq.clipAction } : null} limits={clipLimits.limits} />
        </Pane>
      </div>

      <footer className="statusbar" data-testid="statusbar">
        <StatusText x={x} />
        <span className="grow" />
        <span className="net" data-testid="net-status">
          {netStatusText(netting, x.offlineDevices)}
        </span>
        {offSwitch.shown && (
          <label className="offt" title="Demo only: hold the made-up Netting core unreachable">
            <input type="checkbox" data-testid="netting-offline-switch" checked={offSwitch.held} disabled={offSwitch.busy} onChange={(e) => void offSwitch.set(e.currentTarget.checked)} />
            Netting offline
          </label>
        )}
        <span className="pill" data-testid="netting-pill" data-state={netting} role="status" aria-label={`Netting ${netting}`}>
          {netting}
        </span>
      </footer>
      {x.nameBox && <NameDialog key={`${x.nameBox.mode}:${x.nameBox.initial}`} x={x} />}
      {x.moveBox && <MoveDialog x={x} />}
      {x.trashBox && <TrashDialog x={x} />}
      {x.conflict && <ConflictDialog key={x.conflict.view.path} x={x} />}
      {x.ask && !x.conflict && <AskDialog x={x} />}
      {c.confirmClear && <ClearDialog c={c} />}
      {approvals.current && <ApprovalPrompt key={approvals.current.id} reg={approvals.current} busy={approvals.busy} decide={(id, allow) => void approvals.decide(id, allow)} />}
      <Toasts x={x} />
    </div>
  );
}

interface PaneProps {
  col: "open" | "clipboard";
  name: string;
  icon: string;
  collapsed: boolean;
  onToggle: () => void;
  /** T6: buttons in the header beside the name (Clipboard's Clear), shown while expanded. */
  actions?: ReactNode;
  children: ReactNode;
}

/** T6: the PCs the sync switch names (the device list's names; a placeholder until it is known). */
function syncDevices(names: ReadonlyMap<string, string>): string {
  const list = [...new Set(names.values())];
  return list.length ? list.join(", ") : "your PCs";
}

/** Open or Clipboard: a header with its name and the collapse button; collapsed, a 44 px strip with the icon and the
 *  name written vertically. */
function Pane({ col, name, icon, collapsed, onToggle, actions, children }: PaneProps) {
  const label = `${collapsed ? "Expand" : "Collapse"} ${name}`;
  return (
    <aside className={`pane ${col}${collapsed ? " col" : ""}`} data-col={col} data-testid={`col-${col}`} aria-label={name}>
      <div className="phead">
        {collapsed && <Icon name={icon} size={16} className="picon" />}
        <b className="ptl">{name}</b>
        {!collapsed && actions && <span className="pacts">{actions}</span>}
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
