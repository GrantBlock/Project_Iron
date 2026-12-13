// SPDX-License-Identifier: AGPL-3.0-only
// The Distill shell (T1): the design's window frame (Main.dc.html with LeftNav, TabBar, RightPanel and StatusBar):
// header, left sidebar, viewing area, right sidebar, status bar. T5 adds the tabs and the editor (src/editor/).
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DistillMark } from "./ds";
import { EditorArea } from "./editor/EditorArea";
import { formatWordCount, savedLabel, wordCount } from "./editor/stats";
import { TabStrip } from "./editor/TabStrip";
import { Workspace } from "./editor/workspace";
import type { LibraryView, Platform } from "./platform/types";
import { applyTheme, loadPrefs, prefersDark, savePref, THEME_BUTTONS, type Prefs, type Theme } from "./shell/prefs";
import { ACCENT, report, setTabsSource, type ColumnState, type SyncState } from "./shell/refState";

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
  useSyncExternalStore(ws.subscribe, ws.getVersion);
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
    return setTabsSource(() => ws.info());
  }, [ws]);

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
      if (k === "n" && !e.shiftKey) ws.newNote();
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
  }, [ws]);

  useLayoutEffect(() => {
    applyTheme(prefs.theme, prefs.aura, document.documentElement, prefersDark());
  }, [prefs]);

  const shared = libraries.filter((l) => l.scope === "shared");
  const syncState: SyncState = shared.length === 0 || shared.every((l) => l.status === "no-host") ? "no-host" : shared.some((l) => l.status === "online") ? "online" : "offline";
  const local = libraries.filter((l) => l.scope === "local");

  // Reported during render so the hook is never behind what is on screen.
  report({ version: 1, platform: kind, theme: prefs.theme, aura: prefs.aura, accent: ACCENT, columns: { left, right }, ...ws.info(), libraries: libraries.map(({ id, name, scope, isObsidianVault, reachable }) => ({ id, name, scope, isObsidianVault, reachable })), syncState });

  const setTheme = (theme: Theme) => {
    savePref("theme", theme);
    setPrefs((p) => ({ ...p, theme }));
  };
  const toggle = (c: ColumnState): ColumnState => (c === "expanded" ? "collapsed" : "expanded");

  return (
    <div className="app">
      <header className="header" data-testid="app-header">
        <span className="brand">
          <DistillMark />
          <span>Distill</span>
        </span>
        <TabStrip ws={ws} />
        <button type="button" className="ctl" aria-label="Search">
          Search
        </button>
        <span className="pill" data-testid="sync-pill">
          No Netting host
        </span>
      </header>
      <div className="cols">
        <aside className={`col left ${left}`} data-col="left" data-testid="col-left">
          <div className="col-top">
            <button type="button" className="ctl icon" data-testid="collapse-left" aria-expanded={left === "expanded"} aria-label={left === "expanded" ? "Collapse left sidebar" : "Expand left sidebar"} onClick={() => setLeft(toggle)}>
              {left === "expanded" ? "«" : "»"}
            </button>
          </div>
          <div className="col-body">
            <button type="button" className="ctl">
              Quick open
            </button>
            <button type="button" className="ctl" disabled>
              New note
            </button>
            <div data-testid="library-list">
              <h2 className="label">LOCAL</h2>
              {local.length === 0 ? (
                <p className="empty-line" data-testid="empty-local">
                  No local library yet
                </p>
              ) : (
                local.map((l) => <LibraryRows key={l.id} lib={l} onOpen={(p) => void ws.open(l.id, p)} />)
              )}
              <h2 className="label">SHARED</h2>
              {shared.length === 0 ? (
                <p className="empty-line" data-testid="empty-shared">
                  No shared libraries
                </p>
              ) : (
                shared.map((l) => <LibraryRows key={l.id} lib={l} onOpen={(p) => void ws.open(l.id, p)} />)
              )}
            </div>
            <h2 className="label">Tags</h2>
            <p className="empty-line">No tags</p>
          </div>
          <div className="col-foot">
            <button type="button" className="ctl" aria-haspopup="dialog" aria-expanded={appearance} onClick={() => setAppearance((a) => !a)}>
              Appearance
            </button>
          </div>
        </aside>
        <main className="col view" data-col="view" data-testid="col-view">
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

/** Minimal library rows (T3); T4 replaces them and keeps the test ids. */
function LibraryRows({ lib, onOpen }: { lib: LibraryView; onOpen(path: string): void }) {
  const noteName = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  return (
    <section className="library" data-testid={`library-${lib.id}`}>
      <h3 className="library-name">{lib.name}</h3>
      {lib.scope === "shared" && lib.status !== "online" && (
        <p className="empty-line" data-testid={`library-${lib.id}-status`}>
          {lib.status === "offline" ? "Netting host offline" : "No Netting host"}
        </p>
      )}
      <ul className="note-rows">
        {lib.notes.map((p) => (
          <li
            key={p}
            className="note-row"
            data-testid="note-row"
            title={p}
            tabIndex={0}
            onClick={() => onOpen(p)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onOpen(p);
            }}
          >
            {noteName(p)}
          </li>
        ))}
      </ul>
    </section>
  );
}
