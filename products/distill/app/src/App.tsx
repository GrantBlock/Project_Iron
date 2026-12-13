// SPDX-License-Identifier: AGPL-3.0-only
// The Distill shell (T1): the design's window frame (Main.dc.html with LeftNav, TabBar, RightPanel and StatusBar):
// left sidebar (its top row holds the mark and the name, ISSUES 13), viewing area headed by the tab strip and the sync
// pill, right sidebar, status bar. T5 adds the tabs and the editor (src/editor/), T4 the sidebar (src/sidebar/).
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DistillMark } from "./ds";
import { EditorArea } from "./editor/EditorArea";
import { formatWordCount, savedLabel, wordCount } from "./editor/stats";
import { TabStrip } from "./editor/TabStrip";
import { Workspace } from "./editor/workspace";
import type { Platform } from "./platform/types";
import { Sidebar } from "./sidebar/sidebar";
import { SidebarView } from "./sidebar/SidebarView";
import { applyTheme, loadPrefs, prefersDark, savePref, THEME_BUTTONS, type Prefs, type Theme } from "./shell/prefs";
import { ACCENT, report, setSidebarSource, setTabsSource, type ColumnState, type SyncState } from "./shell/refState";

/** How often the libraries (and so a Shared host's status) are asked again (A: an offline host shows within 10 s). */
const LIBRARY_POLL_MS = 4000;

export interface AppProps {
  platform: Platform;
  kind: "desktop" | "web";
}

const RIGHT_SECTIONS = ["Outline", "Backlinks", "Tags · Properties", "AI notes"];

export function App({ platform, kind }: AppProps) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [left, setLeft] = useState<ColumnState>("expanded");
  const [right, setRight] = useState<ColumnState>("expanded");
  const [appearance, setAppearance] = useState(false);
  const [version, setVersion] = useState("");
  const ws = useMemo(() => new Workspace(platform, kind === "desktop"), [platform, kind]);
  const sb = useMemo(() => new Sidebar(platform, ws), [platform, ws]);
  useSyncExternalStore(ws.subscribe, ws.getVersion);
  useSyncExternalStore(sb.subscribe, sb.getVersion);
  sb.sync();
  const libraries = ws.libraries;
  const active = ws.active;

  useEffect(() => {
    platform.info().then(
      (i) => setVersion(i.version),
      () => setVersion(""),
    );
  }, [platform]);

  useEffect(() => {
    // The web build has no libraries yet (T13); a missing or broken settings file is an empty list, not an error.
    void ws.refreshLibraries();
    const offTabs = setTabsSource(() => ws.info());
    const offSidebar = setSidebarSource(() => sb.info());
    const poll = kind === "desktop" ? setInterval(() => void ws.refreshLibraries(), LIBRARY_POLL_MS) : undefined;
    return () => {
      offTabs();
      offSidebar();
      if (poll) clearInterval(poll);
    };
  }, [ws, sb, kind]);

  useEffect(() => {
    // Closing the window or quitting waits until every tab's text is on disk (review r1 must-fix 1).
    if (kind !== "desktop") return;
    try {
      return platform.onFlushRequest(() => ws.flushAll());
    } catch {
      return undefined;
    }
  }, [platform, kind, ws]);

  useEffect(() => {
    // The editor's keys work wherever the focus is (T5): Ctrl+N, Ctrl+E, Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+Shift+T.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      let done = true;
      if (k === "n" && !e.shiftKey) sb.newNote();
      else if (k === "k" && !e.shiftKey) sb.quickOpen();
      else if (k === "f" && e.shiftKey) sb.search();
      else if (k === "e" && !e.shiftKey) ws.toggleView();
      else if (e.key === "Tab") ws.cycle(e.shiftKey ? -1 : 1);
      else if (k === "t" && e.shiftKey) void ws.reopen();
      else done = false;
      if (done) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ws, sb]);

  useLayoutEffect(() => {
    applyTheme(prefs.theme, prefs.aura, document.documentElement, prefersDark());
  }, [prefs]);

  const shared = libraries.filter((l) => l.scope === "shared");
  const syncState: SyncState = shared.length === 0 || shared.every((l) => l.status === "no-host") ? "no-host" : shared.some((l) => l.status === "online") ? "online" : "offline";
  const pill = syncState === "no-host" ? "No Netting host" : syncState === "online" ? "Synced" : shared.some((l) => l.status === "unauthorized") ? "Sign in again" : "Offline";

  // Reported during render so the hook is never behind what is on screen.
  report({ version: 1, platform: kind, theme: prefs.theme, aura: prefs.aura, accent: ACCENT, columns: { left, right }, ...ws.info(), libraries: libraries.map(({ id, name, scope, isObsidianVault, reachable }) => ({ id, name, scope, isObsidianVault, reachable })), syncState, sidebar: sb.info() });

  const setTheme = (theme: Theme) => {
    savePref("theme", theme);
    setPrefs((p) => ({ ...p, theme }));
  };
  const toggle = (c: ColumnState): ColumnState => (c === "expanded" ? "collapsed" : "expanded");

  return (
    <div className="app">
      <div className="cols">
        <aside className={`col left ${left}`} data-col="left" data-testid="col-left">
          <div className="side-top" data-testid="app-header">
            <span className="brand">
              <DistillMark />
              <span>Distill</span>
            </span>
            <span className="grow" />
            <button type="button" className="ctl icon" data-testid="collapse-left" aria-expanded={left === "expanded"} aria-label={left === "expanded" ? "Collapse left sidebar" : "Expand left sidebar"} onClick={() => setLeft(toggle)}>
              {left === "expanded" ? "«" : "»"}
            </button>
          </div>
          {left === "expanded" && (
            <SidebarView
              sb={sb}
              footer={
                <button type="button" className="side-link" aria-haspopup="dialog" aria-expanded={appearance} onClick={() => setAppearance((a) => !a)}>
                  Appearance
                </button>
              }
            />
          )}
        </aside>
        <main className="col view" data-col="view" data-testid="col-view">
          <div className="view-top">
            <TabStrip ws={ws} />
            <span className={`pill ${syncState}`} data-testid="sync-pill">
              {pill}
            </span>
          </div>
          {active ? (
            <EditorArea ws={ws} tab={active} />
          ) : (
            <p className="empty-view" data-testid="empty-view">
              No note open · Ctrl+N
            </p>
          )}
        </main>
        <aside className={`col right ${right}`} data-col="right" data-testid="col-right">
          <div className="col-top">
            <button type="button" className="ctl icon" data-testid="collapse-right" aria-expanded={right === "expanded"} aria-label={right === "expanded" ? "Collapse right sidebar" : "Expand right sidebar"} onClick={() => setRight(toggle)}>
              {right === "expanded" ? "»" : "«"}
            </button>
          </div>
          <div className="col-body">
            {RIGHT_SECTIONS.map((name) => (
              <button key={name} type="button" className="section" data-testid="section-header" aria-expanded="false">
                {name}
              </button>
            ))}
          </div>
        </aside>
      </div>
      <footer className="status" data-testid="status-bar">
        {active ? (
          <>
            <span>{active.path ? `${(libraries.find((l) => l.id === active.library)?.scope ?? "local").toUpperCase()} · ${active.path}` : "Not saved yet"}</span>
            {active.error && <span className="status-error">{active.error}</span>}
            {ws.lastSavedAt && <span>{savedLabel(new Date(ws.lastSavedAt))}</span>}
            <span>{formatWordCount(wordCount(active.text))}</span>
          </>
        ) : (
          <span>No note open</span>
        )}
        <span className="grow" />
        <span>{version ? `Distill ${version}` : "Distill"}</span>
      </footer>
      {appearance && (
        <div className="dialog" role="dialog" aria-label="Appearance">
          <strong>Appearance</strong>
          <div className="row">
            {THEME_BUTTONS.map((b) => (
              <button key={b.theme} type="button" className="ctl" aria-pressed={prefs.theme === b.theme} onClick={() => setTheme(b.theme)}>
                {b.name}
              </button>
            ))}
          </div>
          <button type="button" className="ctl" onClick={() => setAppearance(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
