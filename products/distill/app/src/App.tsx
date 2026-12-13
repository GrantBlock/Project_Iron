// SPDX-License-Identifier: AGPL-3.0-only
// The Distill shell (T1): the design's empty window frame (Main.dc.html with LeftNav, TabBar, RightPanel and
// StatusBar): header, left sidebar, viewing area, right sidebar, status bar. No behaviour yet beyond collapsing the
// sidebars and the Appearance dialog.
import { useEffect, useLayoutEffect, useState } from "react";
import { DistillMark } from "./ds";
import type { LibraryView, Platform } from "./platform/types";
import { applyTheme, loadPrefs, prefersDark, savePref, THEME_BUTTONS, type Prefs, type Theme } from "./shell/prefs";
import { ACCENT, report, type ColumnState, type SyncState } from "./shell/refState";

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
  const [libraries, setLibraries] = useState<LibraryView[]>([]);

  useEffect(() => {
    platform.info().then(
      (i) => setVersion(i.version),
      () => setVersion(""),
    );
  }, [platform]);

  useEffect(() => {
    // The web build has no libraries yet (T13); a missing or broken settings file is an empty list, not an error.
    if (kind !== "desktop") return;
    try {
      platform.libraries().then(setLibraries, () => setLibraries([]));
    } catch {
      setLibraries([]);
    }
  }, [platform, kind]);

  useLayoutEffect(() => {
    applyTheme(prefs.theme, prefs.aura, document.documentElement, prefersDark());
  }, [prefs]);

  const shared = libraries.filter((l) => l.scope === "shared");
  const syncState: SyncState = shared.length === 0 || shared.every((l) => l.status === "no-host") ? "no-host" : shared.some((l) => l.status === "online") ? "online" : "offline";
  const local = libraries.filter((l) => l.scope === "local");

  // Reported during render so the hook is never behind what is on screen.
  report({ version: 1, platform: kind, theme: prefs.theme, aura: prefs.aura, accent: ACCENT, columns: { left, right }, tabs: [], activeTab: null, libraries: libraries.map(({ id, name, scope, isObsidianVault, reachable }) => ({ id, name, scope, isObsidianVault, reachable })), syncState });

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
        <div className="tabs" role="tablist" aria-label="Open notes" />
        <button type="button" className="ctl icon" aria-label="New tab" title="New tab">
          +
        </button>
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
                local.map((l) => <LibraryRows key={l.id} lib={l} />)
              )}
              <h2 className="label">SHARED</h2>
              {shared.length === 0 ? (
                <p className="empty-line" data-testid="empty-shared">
                  No shared libraries
                </p>
              ) : (
                shared.map((l) => <LibraryRows key={l.id} lib={l} />)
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
          <p className="empty-view" data-testid="empty-view">
            No note open · Ctrl+N
          </p>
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
        <span>No note open</span>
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
function LibraryRows({ lib }: { lib: LibraryView }) {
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
          <li key={p} className="note-row" data-testid="note-row" title={p}>
            {noteName(p)}
          </li>
        ))}
      </ul>
    </section>
  );
}
