// The Shatter shell (T1): the layout of design/screens screen 1 (Main) and 1c (Focus), from the Collide shell.
// Header strip: left panel button, the mark and name, tabs, the mode pill, the Clipboard button. Then the left panel
// (Sessions), the viewing area (the empty session area or Settings) and the right panel (Clipboard, empty until T5),
// and the status bar. Theme and Settings live in prefs.ts (and settings.json in the desktop app). The test hook
// window.__shatter.state() is refState.ts (reference/HOOK.md).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, ShatterMark } from "../ds";
import type { CollideFoldersState, RuntimeStatus, ShatterBridge, VpnSnapshot, VpnState } from "../native/bridge";
import { defaultName, sortForList, type Session, type SessionPatch } from "../native/session";
import { EmptyArea, SessionArea, SettingsTab, TabBar, Toasts, type Notice } from "./parts";
import { applyTheme, loadPrefs, prefersDark, readSettings, savePref, type AuraGround, type Settings, type Theme } from "./prefs";
import { installHook, type ShellSnapshot } from "./refState";
import { applyEvent, pickBackend } from "./sessions";
import { Sidebar } from "./Sidebar";
import { loadVpnBackend, VPN_OFF, type VpnBackend } from "./vpn";
import { loadClipsBackend, mergeClips, sessionClips, transfersOf, type ClipsBackend } from "./clips";
import { ClipList } from "./ClipList";
import type { Clip } from "../native/clip";
import { activateTab, activeTab, closeTab, noTabs, openTab, patchTab, type Tab, type TabsState } from "./tabs";

/** The phone layout (shell.css): the side panels start hidden there and open over the viewing area (A). */
export const PHONE_QUERY = "(max-width: 820px)";
const isPhone = () => {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
  } catch {
    return false;
  }
};

const SETTINGS_TAB = { id: "settings", key: "settings", kind: "settings", title: "Settings", dirty: false } as const;
const MODE_NAME = { host: "Shatter host", connected: "Connected PC" } as const;
/** T3: the header status light's words (text, not colour alone). */
export const VPN_LABEL: Record<VpnState, string> = { off: "Off", connecting: "Connecting", connected: "Connected", dropped: "Dropped", "not-installed": "Not installed" };

/** window.shatter in the desktop app; undefined in a browser. */
const bridge = (): ShatterBridge | undefined => (window as unknown as { shatter?: ShatterBridge }).shatter;

const sessionTabKey = (id: string) => `session:${id}`;
const sessionTab = (s: Session): Tab => ({ id: `session-${s.id}`, key: sessionTabKey(s.id), kind: "session", title: s.name, dirty: false, sessionId: s.id });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Session tabs follow their session: the title follows a rename; a removed session's tab closes. */
export function syncSessionTabs(tabs: TabsState, sessions: readonly Session[]): TabsState {
  let next = tabs;
  for (const t of tabs.tabs) {
    if (t.kind !== "session" || !t.sessionId) continue;
    const s = sessions.find((x) => x.id === t.sessionId);
    next = s ? patchTab(next, t.id, { title: s.name }) : closeTab(next, t.id);
  }
  return next;
}

export function Shell() {
  const [prefs] = useState(loadPrefs);
  const [theme, setTheme] = useState<Theme>(prefs.theme);
  const [aura, setAura] = useState<AuraGround>(prefs.aura);
  const [settings, setSettings] = useState<Settings>(prefs.settings);
  const [panels, setPanels] = useState(() => {
    const open = !isPhone();
    return { left: open, right: open };
  });
  const [tabs, setTabs] = useState<TabsState>(noTabs);
  const [focus, setFocus] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // T2: the sessions (sessions.ts picks the desktop app, the browser's localStorage or ?sample).
  const [backend] = useState(() => pickBackend(window.location.search, bridge()));
  const [sessionList, setSessionList] = useState<Session[]>(() => backend.initial());
  const [problem, setProblem] = useState<string | null>(null);
  const [host, setHost] = useState<RuntimeStatus | null>(null);
  const sessions = useMemo(() => sortForList(sessionList), [sessionList]);
  // T3: the mesh VPN (desktop: the main process's watcher; dev browser with ?fakeVpn=1: the test fake).
  const [vpnBackend, setVpnBackend] = useState<VpnBackend | null>(null);
  const [vpn, setVpn] = useState<VpnSnapshot>(VPN_OFF);
  const fail = useCallback((e: unknown) => setNotice({ tone: "error", text: message(e) }), []);
  // T4: communal clips (desktop: the host's, through main; dev browser with ?fake: the test door).
  const [clipsBackend, setClipsBackend] = useState<ClipsBackend | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [folders, setFolders] = useState<CollideFoldersState | null>(null);

  useEffect(() => {
    bridge()
      ?.collide?.folders()
      .then(setFolders)
      .catch(() => undefined);
  }, []);

  const saveFolders = async (list: string[]) => {
    const b = bridge();
    if (!b?.collide) return;
    try {
      setFolders(await b.collide.saveFolders(list));
      setNotice({ tone: "success", text: "Folders saved" });
    } catch (e) {
      fail(e);
    }
  };

  const refreshHost = useCallback(() => {
    bridge()
      ?.host?.status()
      .then(setHost)
      .catch(() => undefined);
  }, []);

  const reload = useCallback(() => {
    backend
      .list()
      .then((list) => {
        setSessionList(list);
        setProblem(null);
      })
      .catch((e: unknown) => setProblem(message(e)));
  }, [backend]);

  // Load the list, then follow changes made elsewhere (another PC through the host, another browser tab).
  useEffect(() => {
    const stop = backend.subscribe((e) => {
      if (e.type === "resync") reload();
      else setSessionList((l) => applyEvent(l, e));
    });
    reload();
    refreshHost();
    return stop;
  }, [backend, reload, refreshHost]);

  useEffect(() => {
    let live = true;
    let stop = () => undefined as void;
    let loaded: VpnBackend | null = null;
    loadVpnBackend(window.location.search, bridge())
      .then((b) => {
        loaded = b;
        if (!live) return b.close();
        setVpnBackend(b);
        stop = b.subscribe(setVpn);
        return b.status().then((s) => {
          if (live) setVpn(s);
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop();
      loaded?.close();
    };
  }, []);

  useEffect(() => {
    let live = true;
    let stop = () => undefined as void;
    let loaded: ClipsBackend | null = null;
    loadClipsBackend(window.location.search, bridge())
      .then((b) => {
        loaded = b;
        if (!live) return b.close();
        setClipsBackend(b);
        stop = b.subscribe((c) => setClips((l) => mergeClips(l, [c])));
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop();
      loaded?.close();
    };
  }, []);

  const vpnAction = async (run: (b: VpnBackend) => Promise<VpnSnapshot>, optimistic?: VpnSnapshot["state"]) => {
    if (!vpnBackend) return;
    if (optimistic) setVpn((v) => ({ ...v, state: optimistic, message: undefined }));
    try {
      setVpn(await run(vpnBackend));
    } catch (e) {
      fail(e);
      vpnBackend.status().then(setVpn, () => undefined);
    }
  };

  // Session tabs follow their sessions.
  useEffect(() => {
    setTabs((t) => syncSessionTabs(t, sessionList));
  }, [sessionList]);

  // The theme on <html>, remembered; "system" follows the computer while it is on.
  useEffect(() => {
    applyTheme(theme, aura, document.documentElement, prefersDark());
    savePref("theme", theme);
    savePref("aura", aura);
    if (theme !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const change = () => applyTheme(theme, aura, document.documentElement, mq.matches);
    mq.addEventListener?.("change", change);
    return () => mq.removeEventListener?.("change", change);
  }, [theme, aura]);

  // The desktop app's settings.json wins over the browser copy.
  useEffect(() => {
    let live = true;
    bridge()
      ?.settings.get()
      .then((s) => {
        if (live) setSettings(readSettings(s));
      })
      .catch((e: unknown) => {
        if (live) setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const front = activeTab(tabs);
  const frontSession = front?.kind === "session" ? (sessionList.find((x) => x.id === front.sessionId) ?? null) : null;
  const frontId = frontSession?.id ?? null;
  const transfers = useMemo(() => transfersOf(clips), [clips]);
  const frontClips = useMemo(() => sessionClips(clips, frontId), [clips, frontId]);

  // T4: main hears which session is in front (new items from the watched folders go to it); its clips are listed.
  useEffect(() => {
    if (!clipsBackend) return;
    clipsBackend.setActive(frontId);
    if (!frontId) return;
    let live = true;
    clipsBackend
      .list(frontId)
      .then((l) => {
        if (live) setClips((all) => mergeClips(all, l));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clipsBackend, frontId]);

  // The read-only test hook: always the latest state.
  const snapshot = useRef<ShellSnapshot | null>(null);
  snapshot.current = { tabs: tabs.tabs, active: tabs.active, theme, aura, left: panels.left, right: panels.right, mode: settings.mode, port: settings.port, sessions, vpn, transfers };
  useEffect(() => installHook(() => snapshot.current!), []);

  const openSettings = useCallback((section: string | null) => {
    setTabs((s) => openTab(s, { ...SETTINGS_TAB }));
    setFocus(section);
  }, []);

  const openSession = useCallback((s: Session) => {
    setTabs((t) => openTab(t, sessionTab(s)));
    // On a phone the left panel lies over the viewing area: get it out of the way (A).
    if (isPhone()) setPanels((p) => ({ ...p, left: false }));
  }, []);

  const newSession = async () => {
    try {
      const s = await backend.create({ name: defaultName(sessionList) });
      setSessionList((l) => applyEvent(l, { type: "session-created", session: s }));
      openSession(s);
    } catch (e) {
      fail(e);
    }
  };

  const updateSession = async (id: string, patch: SessionPatch) => {
    try {
      const s = await backend.update(id, patch);
      setSessionList((l) => applyEvent(l, { type: "session-changed", session: s }));
    } catch (e) {
      fail(e);
      reload();
    }
  };

  const exportSession = async (id: string) => {
    try {
      const text = await backend.exportZip(id);
      if (text) setNotice({ tone: "success", text });
    } catch (e) {
      fail(e);
    }
  };

  const setPassword = async (password: string) => {
    const b = bridge();
    if (!b?.host) return;
    try {
      setHost(await b.host.setPassword(password));
      setNotice({ tone: "success", text: password ? "Access password set" : "Access password removed" });
      reload();
    } catch (e) {
      fail(e);
    }
  };

  const save = async (next: Settings) => {
    setSettings(next);
    savePref("settings", next);
    const b = bridge();
    if (!b) {
      setNotice({ tone: "success", text: "Settings saved" });
      return;
    }
    try {
      setSettings(readSettings(await b.settings.save(next)));
      setNotice({ tone: "success", text: "Settings saved" });
      // The save location, the mode or the host may have changed: list again.
      reload();
      refreshHost();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="app" data-testid="shell">
      <header className="topbar">
        <button
          type="button"
          className="paneltog"
          aria-label="Show or hide left panel"
          title="Show or hide left panel"
          aria-pressed={panels.left}
          onClick={() => setPanels((p) => ({ ...p, left: !p.left }))}
        >
          <Icon name="panel-left" />
        </button>
        <span className="brand">
          <ShatterMark size={28} />
          <span className="word">Shatter</span>
        </span>
        <TabBar tabs={tabs.tabs} active={tabs.active} onActivate={(id) => setTabs((s) => activateTab(s, id))} onClose={(id) => setTabs((s) => closeTab(s, id))} />
        <span className="topend">
          <span role="status" aria-label="Mesh VPN" className="vpnlight label" data-state={vpn.state} title={vpn.message ?? `Mesh VPN: ${VPN_LABEL[vpn.state]}`}>
            <span className="dot" aria-hidden="true" />
            {VPN_LABEL[vpn.state]}
          </span>
          <button type="button" className="mode label" data-testid="mode-pill" title={`This PC is the ${MODE_NAME[settings.mode]} (port ${settings.port}). Open Settings`} onClick={() => openSettings("computer")}>
            <span className="dot" />
            {MODE_NAME[settings.mode]}
          </button>
          <button
            type="button"
            className="paneltog"
            style={{ marginBottom: 0 }}
            aria-label="Show or hide clipboard"
            title="Show or hide clipboard"
            aria-pressed={panels.right}
            onClick={() => setPanels((p) => ({ ...p, right: !p.right }))}
          >
            <Icon name="panel-right" />
          </button>
        </span>
      </header>
      <div className="rowbody">
        {panels.left && (
          <Sidebar
            onAppearance={() => openSettings("appearance")}
            onSettings={() => openSettings(null)}
            sessions={sessions}
            activeSession={frontSession?.id ?? null}
            problem={problem}
            onNewSession={() => void newSession()}
            onOpenSession={(id) => {
              const s = sessionList.find((x) => x.id === id);
              if (s) openSession(s);
            }}
            onUpdateSession={(id, patch) => void updateSession(id, patch)}
            onExportSession={(id) => void exportSession(id)}
            vpn={vpn}
            onConnect={vpnBackend && vpnBackend.kind !== "none" ? () => void vpnAction((b) => b.connect(), "connecting") : undefined}
            onDisconnect={vpnBackend && vpnBackend.kind !== "none" ? () => void vpnAction((b) => b.disconnect()) : undefined}
          />
        )}
        <main className="view">
          {front?.kind === "settings" ? (
            <SettingsTab
              saved={settings}
              onSave={(s) => void save(s)}
              theme={theme}
              aura={aura}
              onTheme={setTheme}
              onAura={setAura}
              onClose={() => setTabs((s) => closeTab(s, SETTINGS_TAB.id))}
              focus={focus}
              desktop={!!bridge()?.dialog}
              host={host}
              onChooseFolder={(current) => bridge()?.dialog?.chooseFolder(current) ?? Promise.resolve(null)}
              onPassword={(pw) => void setPassword(pw)}
              folders={folders}
              onSaveFolders={(list) => void saveFolders(list)}
            />
          ) : frontSession ? (
            <SessionArea session={frontSession} onExport={() => void exportSession(frontSession.id)} />
          ) : (
            <EmptyArea />
          )}
        </main>
        {panels.right && (
          <aside className="clip" aria-label="Clipboard" data-testid="clipboard">
            <div className="head">
              <span className="label">Clipboard</span>
              {frontSession ? (
                <span className="label" data-testid="clip-count">
                  {frontClips.length}
                </span>
              ) : (
                <Icon name="clipboard" size={14} />
              )}
            </div>
            {frontSession ? <ClipList clips={frontClips} /> : <p className="empty">Open a session to see its clipboard. Pinned clips from every PC in the session show here.</p>}
          </aside>
        )}
      </div>
      <footer className="statusbar">
        <span data-testid="status-mode">
          {MODE_NAME[settings.mode]} · port {settings.port}
        </span>
        <span className="grow" />
        {host?.mode === "host" && settings.mode === "host" && <span data-testid="status-server">{host.server === "listening" ? `Host server on port ${host.port}` : host.server === "no-password" ? "Host server off: no access password" : "Host server not running"}</span>}
        <span>{front?.kind === "settings" ? "Settings" : frontSession ? frontSession.name : "No session open"}</span>
      </footer>
      <Toasts notice={notice} />
    </div>
  );
}
