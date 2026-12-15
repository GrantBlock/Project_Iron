// SPDX-License-Identifier: AGPL-3.0-only
// The Distill shell (T1): the design's window frame (Main.dc.html with LeftNav, TabBar, RightPanel and StatusBar):
// left sidebar (its top row holds the mark and the name, ISSUES 13), viewing area headed by the tab strip and the sync
// pill, right sidebar, status bar. T5 adds the tabs and the editor (src/editor/), T4 the sidebar (src/sidebar/).
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DistillMark } from "./ds";
import { EditorArea } from "./editor/EditorArea";
import { wordCount } from "./editor/stats";
import { TabStrip } from "./editor/TabStrip";
import { Workspace } from "./editor/workspace";
import type { LibraryView, Platform } from "./platform/types";
import { Sidebar } from "./sidebar/sidebar";
import { SidebarView } from "./sidebar/SidebarView";
import { applyTheme, loadPrefs, prefersDark, savePref, THEME_BUTTONS, type Prefs, type Theme } from "./shell/prefs";
import { ACCENT, report, setAiSource, setAudioSource, setInkSource, setIndexSource, setIntegrationsSource, setSearchSource, setShellSource, setSidebarSource, setTabsSource, type ColumnState, type SyncState } from "./shell/refState";
import { statusBarItems, statusBarText, syncPillText, type StatusBarInput } from "./shell/statusBar";
import { applyEditorLook } from "./settings/apply";
import { SettingsController, type InitialSettings } from "./settings/controller";
import type { Settings } from "./settings/schema";
import { SettingsView } from "./settings/SettingsView";
import { RightPanel } from "./shell/RightPanel";
import { setInAppConflictWindow } from "./platform/jolt";
import { ConflictWindow } from "./sync/ConflictWindow";
import { SyncController } from "./sync/controller";
import type { SyncSnapshot } from "./sync/types";
import { QuickOpen } from "./search/QuickOpen";
import { SearchService } from "./search/service";
import "./search/search.css";
import { Integrations } from "./integrations/controller";
import { FragDialog } from "./integrations/FragDialog";
import { AiController } from "./ai/controller";
import { InkController } from "./ink/controller";
import { AudioController } from "./audio/controller";
import { InkDialog } from "./ink/InkDialog";
import { showDemoBadge } from "./shell/demo";
import { hasDesktopBridge } from "./platform/desktop";
import { layoutFor, type LayoutClass } from "./web/layout";
import { PhoneView, type Pane } from "./web/PhoneView";
import { AiSheet } from "./web/AiSheet";
import "./web/web.css";
import { CollectDialog } from "./ai/CollectDialog";

/** How often the libraries (and so a Shared host's status) are asked again (A: an offline host shows within 10 s). */
const LIBRARY_POLL_MS = 4000;

export interface AppProps {
  platform: Platform;
  kind: "desktop" | "web";
  /** T14: what start.tsx read before the first paint (null = the bridge has no settings). */
  initialSettings?: InitialSettings;
  /** T14: the libraries read at start (null = not known yet); the 4 s poll keeps them current as before. */
  initialLibraries?: LibraryView[] | null;
  /** T13: the web build's session (absent in the desktop build): how it came, whether there is a token, and the way back to Hoard. */
  web?: WebSession;
  /** T13: the look the host page asked for (mountDistill's `theme`). */
  initialPrefs?: Prefs;
}

export interface WebSession {
  mode: "mount" | "frame" | "page";
  token: boolean;
  host: string | null;
  /** The way back to Hoard (`exit-to-hoard`), when the host page gave one or a parent frames Distill. */
  navigate?: () => void;
  /** The in-page bridge's members (`state().web.bridge`, review r1). */
  bridge?: string[];
}

export function App({ platform, kind, initialSettings = null, initialLibraries = null, web, initialPrefs }: AppProps) {
  const [prefs, setPrefs] = useState<Prefs>(() => initialPrefs ?? (initialSettings && initialSettings !== "failed" ? { theme: initialSettings.settings.theme.mode, aura: initialSettings.settings.theme.aura } : loadPrefs()));
  // T13: the web build with a session runs everything the desktop runs (its platform is the configured web one).
  const full = kind === "desktop" || !!web?.token;
  const [width, setWidth] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 1440));
  const layout: LayoutClass = kind === "web" ? layoutFor(width) : "desktop";
  const touch = !!web?.token && layout !== "desktop";
  const [pane, setPane] = useState<Pane>("libraries");
  const [phoneLib, setPhoneLib] = useState<string | null>(null);
  const [phoneFolder, setPhoneFolder] = useState("");
  const [sheet, setSheet] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appearanceStatus, setAppearanceStatus] = useState<string | null>(null);
  const [left, setLeft] = useState<ColumnState>("expanded");
  const [right, setRight] = useState<ColumnState>("expanded");
  const [appearance, setAppearance] = useState(false);
  const [version, setVersion] = useState("");
  const ws = useMemo(() => {
    const w = new Workspace(platform, full);
    if (initialLibraries && full) w.libraries = initialLibraries;
    return w;
    // initialLibraries is only the first value; later lists come from refreshLibraries.
  }, [platform, full]);
  // T14: the settings (per device); the workspace takes the editor settings and the default scope from the saved ones.
  const st = useMemo(() => {
    const c = new SettingsController(platform, initialSettings, loadPrefs());
    if (c.available) {
      ws.setEditorSettings(c.saved.editor);
      ws.defaultScope = c.saved.defaultScope;
    }
    return c;
  }, [platform, ws]);
  const sb = useMemo(() => new Sidebar(platform, ws, { attachFirst: true }), [platform, ws]);
  useEffect(() => sb.attach(), [sb]);
  const sc = useMemo(() => new SyncController(platform, ws), [platform, ws]);
  const search = useMemo(() => {
    const s = new SearchService(platform, ws, {
      recent: () => sb.info().recent,
      createTarget: () => sb.createTarget(),
      expandLeft: () => setLeft("expanded"),
      notice: (t) => sb.showNotice(t),
    });
    sb.search = s;
    return s;
  }, [platform, ws, sb]);
  // T9: Jolt, Collide and Frag; status asked at start and every 4 s (desktop entry only: the web build has none).
  const ig = useMemo(() => new Integrations(platform, ws), [platform, ws]);
  useSyncExternalStore(ig.subscribe, ig.getVersion);
  // T10: Distill actions and AI; status asked at start and every 4 s (desktop entry only).
  const ai = useMemo(() => new AiController(platform, ws), [platform, ws]);
  useSyncExternalStore(ai.subscribe, ai.getVersion);
  const ink = useMemo(() => new InkController(platform, ws), [platform, ws]);
  useSyncExternalStore(ink.subscribe, ink.getVersion);
  const audio = useMemo(() => new AudioController(platform, ws, ai), [platform, ws, ai]);
  useSyncExternalStore(audio.subscribe, audio.getVersion);
  useSyncExternalStore(ws.subscribe, ws.getVersion);
  useSyncExternalStore(sb.subscribe, sb.getVersion);
  useSyncExternalStore(sc.subscribe, sc.getVersion);
  useSyncExternalStore(search.subscribe, search.getVersion);
  useSyncExternalStore(st.subscribe, st.getVersion);
  sb.sync();
  const libraries = ws.libraries;
  const active = ws.active;

  useEffect(() => {
    // T13: the layout follows the window's width.
    if (kind !== "web") return;
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [kind]);
  const activeId = active?.id ?? null;
  useEffect(() => {
    // T13: on a phone a note that opens (from the list, from search) shows the editor pane.
    if (activeId && touch) setPane("editor");
  }, [activeId, touch]);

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
    const offIndex = setIndexSource(() => ws.index.counts());
    const offSearch = setSearchSource(() => search.state());
    // T7: the search index (cache, then the files); the web build has no libraries (T13).
    if (full) search.start();
    const poll = full ? setInterval(() => void ws.refreshLibraries(), LIBRARY_POLL_MS) : undefined;
    return () => {
      offTabs();
      offSidebar();
      offIndex();
      offSearch();
      if (poll) clearInterval(poll);
    };
  }, [ws, sb, full, search]);

  useEffect(() => {
    // T8: the sync snapshot and the conflict window (the in-app one stands in for Jolt's, ISSUES 8).
    if (!full) return;
    ws.conflictCheck = (l, p) => sc.hasConflict(l, p);
    const offWindow = setInAppConflictWindow(sc.openWindow);
    void sc.start();
    return () => {
      offWindow();
      sc.stop();
      ws.conflictCheck = null;
    };
  }, [full, ws, sc]);

  useEffect(() => {
    ig.host = { createTarget: () => sb.createTarget(), sidebarNotice: (t) => sb.showNotice(t), showRight: () => setRight("expanded") };
    sb.integrations = { agent: () => ig.status.agent, reveal: (l, p) => void ig.reveal(l, p) };
    const off = setIntegrationsSource(() => ig.state());
    if (kind === "desktop") ig.start();
    return () => {
      ig.stop();
      off();
      sb.integrations = null;
      ig.host = null;
    };
  }, [ig, sb, kind]);

  useEffect(() => {
    // T16: the recorder (enabled only where the bridge declares audio), the players of audio embeds, the transcription.
    ws.audioHost = { player: (tab, target) => audio.player(tab, target) };
    const off = setAudioSource(() => audio.state());
    void audio.start();
    return () => {
      off();
      audio.stop();
      ws.audioHost = null;
    };
  }, [audio, ws]);

  useEffect(() => {
    // T12: the pen (enabled only where the bridge declares ink) and the previews of ink embeds.
    ws.inkHost = { preview: (tab, target) => ink.preview(tab, target), open: (tab, target) => void ink.openEmbed(tab, target) };
    const off = setInkSource(() => ink.state());
    void ink.start();
    return () => {
      off();
      ws.inkHost = null;
    };
  }, [ink, ws]);

  useEffect(() => {
    ai.host = { showRight: () => setRight("expanded") };
    const off = setAiSource(() => ai.state());
    if (full) ai.start();
    return () => {
      ai.stop();
      off();
      ai.host = null;
    };
  }, [ai, full]);

  useEffect(() => {
    // Closing the window or quitting waits until every tab's text is on disk (review r1 must-fix 1).
    if (!full) return;
    try {
      // T16 review r1: a recording still running is ended and saved first (the web build's unmount, a window that closes).
      return platform.onFlushRequest(() => audio.flushRecording().then(() => ws.flushAll()));
    } catch {
      return undefined;
    }
  }, [platform, full, ws, audio]);

  useEffect(() => {
    // The editor's keys work wherever the focus is (T5): Ctrl+N, Ctrl+E, Ctrl+Tab / Ctrl+Shift+Tab, Ctrl+Shift+T.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      let done = true;
      if (e.key === "," && !e.shiftKey) {
        if (st.available) setSettingsOpen(true);
        else done = false;
      } else if (k === "n" && !e.shiftKey) sb.newNote();
      else if (k === "k" && !e.shiftKey) sb.quickOpen();
      else if (k === "f" && e.shiftKey) sb.openSearch();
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
  }, [ws, sb, st]);

  useEffect(() => {
    // T14: an accepted Save applies the returned settings: the look, the editor, the default scope; localStorage mirrors the theme.
    // Review r1 must-fix 1: so does a later load that read the real file after a start that could not (read-only lifted).
    const apply = (s: Settings) => {
      savePref("theme", s.theme.mode);
      savePref("aura", s.theme.aura);
      setPrefs({ theme: s.theme.mode, aura: s.theme.aura });
      applyEditorLook(s.editor);
      ws.setEditorSettings(s.editor);
      ws.defaultScope = s.defaultScope;
    };
    st.onSaved = apply;
    st.onLoaded = (s) => {
      apply(s);
      setAppearanceStatus(null);
    };
    st.start();
    return () => {
      st.stop();
      st.onSaved = null;
      st.onLoaded = null;
    };
  }, [st, ws]);

  useLayoutEffect(() => {
    applyTheme(prefs.theme, prefs.aura, document.documentElement, prefersDark());
  }, [prefs]);

  const shared = libraries.filter((l) => l.scope === "shared");
  // T8: with a sync bridge, syncState (T3/T4 values) follows the snapshot, so the two never disagree.
  const fromLibs: SyncState = shared.length === 0 || shared.every((l) => l.status === "no-host") ? "no-host" : shared.some((l) => l.status === "online") ? "online" : "offline";
  // T8: with a sync bridge the pill follows the main process's snapshot (contract "Tab, pill, banner, state").
  const snap = sc.snapshot;
  const syncState: SyncState = snap ? (snap.state === "no-host" ? "no-host" : snap.state === "offline" ? "offline" : "online") : fromLibs;
  const sync: SyncSnapshot = snap ?? { state: syncState, queued: 0, conflicts: [] };
  const signIn = shared.some((l) => l.status === "unauthorized");
  const pillState = sync.state;
  const pill = syncPillText(sync, { signIn });
  const firstConflict = sync.state === "conflict" ? sync.conflicts[0] : undefined;
  const activeConflict = active ? sc.conflictOf(active.library, active.path) : null;

  // T14: the status bar's input, read live for state().statusBar (a save's "Saved HH:MM" shows before React re-renders).
  const statusInput = (): StatusBarInput => {
    const a = ws.active;
    const l = a ? ws.libraries.find((x) => x.id === a.library) : undefined;
    const s = sc.snapshot ?? sync;
    return {
      // Review r1 nit 4: no badge for a note whose library is not in the list (removed, or not known yet), rather than LOCAL.
      scope: a?.path && l ? l.scope : null,
      libraryName: l?.name ?? null,
      path: a?.path ?? null,
      savedAt: a ? ws.lastSavedAt : null,
      words: a ? wordCount(a.text) : null,
      error: a?.error ?? null,
      sync: s,
    };
  };
  const statusItems = statusBarItems(statusInput());
  setShellSource(() => ({ settings: st.state(), settingsNotice: st.notice, statusBar: statusBarText(statusInput()) }));

  // Reported during render so the hook is never behind what is on screen.
  report({ version: 1, platform: kind, theme: prefs.theme, aura: prefs.aura, accent: ACCENT, columns: { left, right }, ...ws.info(), libraries: libraries.map(({ id, name, scope, isObsidianVault, reachable, status }) => (scope === "shared" && status !== "no-host" && status !== "local" ? { id, name, scope, isObsidianVault, reachable, status } : { id, name, scope, isObsidianVault, reachable })), syncState, sidebar: sb.info(), index: ws.index.counts(), sync, search: search.state(), settings: st.state(), settingsNotice: st.notice, statusBar: statusBarText(statusInput()), integrations: ig.state(), ai: ai.state(), ink: ink.state(), audio: audio.state(), layout, web: { mode: web?.mode ?? "page", token: !!web?.token, host: web?.host ?? null, ...(web?.bridge ? { bridge: [...web.bridge] } : {}), pane: touch && layout === "phone" ? pane : null, sheet: touch && sheet } });

  const setTheme = (theme: Theme) => {
    // Review r1 must-fix 1: while the settings are read-only the theme changes for this session only (no Save, no mirror).
    if (st.available && st.readOnly) {
      setPrefs((p) => ({ ...p, theme }));
      setAppearanceStatus("For this session only: settings could not be read, so the theme is not saved.");
      return;
    }
    savePref("theme", theme);
    setPrefs((p) => ({ ...p, theme }));
    // T14: with a settings bridge the Appearance dialog saves the theme in the settings too (theme only, key kept).
    if (!st.available) return;
    setAppearanceStatus(null);
    const next = { ...st.saved, theme: { ...st.saved.theme, mode: theme } };
    st.save({ settings: next }).then(
      (r) => {
        if (!r.ok) setAppearanceStatus(`The theme was not saved: ${r.errors.map((e) => e.message).join(" ")}`);
      },
      (e: unknown) => setAppearanceStatus(`The theme was not saved: ${e instanceof Error ? e.message : String(e)}`),
    );
  };
  const pillNode = (
    firstConflict ? (
                  <button type="button" className={`pill ${pillState}`} data-testid="sync-pill" data-state={pillState} title="Open the first conflict" onClick={() => sc.reopen(firstConflict.library, firstConflict.path)}>
                    <span className="pill-dot" data-testid="sync-pill-dot" aria-hidden="true" />
                    {pill}
                  </button>
                ) : (
                  <span className={`pill ${pillState}`} data-testid="sync-pill" data-state={pillState}>
                    <span className="pill-dot" data-testid="sync-pill-dot" aria-hidden="true" />
                    {pill}
                  </span>
                )
  );
  // T15: the demo build's label (src/shell/demo.ts).
  const demoBadge = showDemoBadge(typeof location !== "undefined" ? location.search : "", hasDesktopBridge());
  const toggle = (c: ColumnState): ColumnState => (c === "expanded" ? "collapsed" : "expanded");

  return (
    <div className={`app layout-${layout}${touch ? " touch" : ""}`} data-testid="app-root" data-layout={layout}>
      {touch && layout === "phone" ? (
        <PhoneView
          platform={platform}
          ws={ws}
          sb={sb}
          pane={pane}
          setPane={setPane}
          library={phoneLib}
          setLibrary={setPhoneLib}
          folder={phoneFolder}
          setFolder={setPhoneFolder}
          pill={pillNode}
          onSearch={() => sb.quickOpen()}
          onSheet={active ? () => setSheet(true) : undefined}
          exit={web?.navigate}
          editor={active ? <EditorArea ws={ws} tab={active} ig={ig} ai={ai} ink={ink} audio={audio} /> : null}
        />
      ) : (
      <div className="cols">
        <aside className={`col left ${left}`} data-col="left" data-testid="col-left">
          <div className="side-top" data-testid="app-header">
            <span className="brand">
              <DistillMark />
              <span>Distill</span>
            </span>
            {demoBadge && (
              <span className="demo-badge" data-testid="demo-badge" title="This is the demo build with invented sample data">
                Demo data
              </span>
            )}
            <span className="grow" />
            {touch && web?.navigate && (
              <button type="button" className="ctl tap" data-testid="exit-to-hoard" onClick={web.navigate}>
                ‹ Hoard
              </button>
            )}
            {touch && (
              <button type="button" className="ctl tap" data-testid="search-open" aria-label="Search" onClick={() => sb.quickOpen()}>
                ⌕
              </button>
            )}
            <button type="button" className="ctl icon" data-testid="collapse-left" aria-expanded={left === "expanded"} aria-label={left === "expanded" ? "Collapse left sidebar" : "Expand left sidebar"} onClick={() => setLeft(toggle)}>
              {left === "expanded" ? "«" : "»"}
            </button>
          </div>
          {web && !web.token ? (
            <p className="web-no-token" data-testid="web-no-token" role="status">
              Open Distill from Hoard to sign in. This page has no session, so it shows no libraries and sends nothing.
            </p>
          ) : left === "expanded" && (
            <SidebarView
              sb={sb}
              search={search}
              footer={
                <>
                  <button type="button" className="side-link" aria-haspopup="dialog" aria-expanded={appearance} onClick={() => setAppearance((a) => !a)}>
                    Appearance
                  </button>
                  {st.available && (
                    <button type="button" className="side-link" data-testid="open-settings" aria-pressed={settingsOpen} onClick={() => setSettingsOpen(true)}>
                      Settings
                    </button>
                  )}
                </>
              }
            />
          )}
        </aside>
        <main className="col view" data-col="view" data-testid="col-view">
          <div className="view-top">
            <TabStrip
              ws={ws}
              onConflict={(id) => {
                const t = ws.tabs.find((x) => x.id === id);
                if (t?.library && t.path) sc.reopen(t.library, t.path);
              }}
            />
            {pillNode}
            {touch && active && (
              <button type="button" className="ctl tap" data-testid="ai-sheet-open" aria-label="AI notes" onClick={() => setSheet(true)}>
                AI
              </button>
            )}
          </div>
          {activeConflict && active?.library && active.path && (
            <div className="conflict-banner" data-testid="conflict-banner" role="alert">
              <span>
                <b>Conflict</b> · this page changed on {activeConflict.theirsPC} while this PC had its own changes. Nothing is lost until you choose.
              </span>
              <span className="grow" />
              <button type="button" className="ctl" onClick={() => sc.reopen(active.library!, active.path!)}>
                Choose…
              </button>
            </div>
          )}
          {sc.notice && (
            <div className="sync-notice" data-testid="conflict-notice" role="status">
              {sc.notice}
            </div>
          )}
          {st.notice && (
            <div className="settings-notice" data-testid="settings-notice" role="status">
              <span>{st.notice}</span>
              <span className="grow" />
              <button type="button" className="ctl" data-testid="settings-notice-dismiss" onClick={() => st.dismissNotice()}>
                Dismiss
              </button>
            </div>
          )}
          <div className="view-body" hidden={settingsOpen && st.available}>
            {active ? (
              <EditorArea ws={ws} tab={active} ig={ig} ai={ai} ink={ink} audio={audio} />
            ) : (
              <p className="empty-view" data-testid="empty-view">
                No note open · Ctrl+N
              </p>
            )}
          </div>
          {settingsOpen && st.available && <SettingsView ctl={st} platform={platform} onClose={() => setSettingsOpen(false)} onLibrariesChanged={() => void ws.refreshLibraries()} />}
        </main>
        {!touch && (
        <aside className={`col right ${right}`} data-col="right" data-testid="col-right">
          <div className="col-top">
            <button type="button" className="ctl icon" data-testid="collapse-right" aria-expanded={right === "expanded"} aria-label={right === "expanded" ? "Collapse right sidebar" : "Expand right sidebar"} onClick={() => setRight(toggle)}>
              {right === "expanded" ? "»" : "«"}
            </button>
          </div>
          <RightPanel ws={ws} sb={sb} ig={ig} ai={ai} />
        </aside>
        )}
      </div>
      )}
      <footer className="status" data-testid="status-bar">
        {statusItems.map((it) => (
          <span key={it.id} className={it.id === "statusbar-error" ? "status-error" : it.id} data-testid={it.id === "statusbar-error" ? undefined : it.id}>
            {it.text}
          </span>
        ))}
        <span className="grow" />
        <span>{version ? `Distill ${version}` : "Distill"}</span>
      </footer>
      <div className={`quick-layer ${left}`}>
        <QuickOpen search={search} />
      </div>
      {touch && sheet && active && <AiSheet ai={ai} tab={active} onClose={() => setSheet(false)} />}
      {ink.drawing && <InkDialog ink={ink} />}
      {ai.collect && <CollectDialog key={ai.collect.seq} ai={ai} state={ai.collect} />}
      {ig.frag && <FragDialog key={ig.frag.seq} ig={ig} platform={platform} state={ig.frag} />}
      {sc.window && <ConflictWindow key={sc.window.seq} req={sc.window.req} answer={sc.window.answer} />}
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
          {appearanceStatus && (
            <span className="appearance-status" role="status">
              {appearanceStatus}
            </span>
          )}
          <button type="button" className="ctl" onClick={() => setAppearance(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
