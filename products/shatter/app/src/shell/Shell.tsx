// The Shatter shell (T1): the layout of design/screens screen 1 (Main) and 1c (Focus), from the Collide shell.
// Header strip: left panel button, the mark and name, tabs, the mode pill, the Clipboard button. Then the left panel
// (Sessions), the viewing area (the empty session area or Settings) and the right panel (Clipboard, empty until T5),
// and the status bar. Theme and Settings live in prefs.ts (and settings.json in the desktop app). The test hook
// window.__shatter.state() is refState.ts (reference/HOOK.md).
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, ShatterMark } from "../ds";
import type { ShatterBridge } from "../native/bridge";
import { EmptyArea, SettingsTab, TabBar, Toasts, type Notice } from "./parts";
import { applyTheme, loadPrefs, prefersDark, readSettings, savePref, type AuraGround, type Settings, type Theme } from "./prefs";
import { installHook, type ShellSnapshot } from "./refState";
import { Sidebar } from "./Sidebar";
import { activateTab, activeTab, closeTab, noTabs, openTab, type TabsState } from "./tabs";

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

/** window.shatter in the desktop app; undefined in a browser. */
const bridge = (): ShatterBridge | undefined => (window as unknown as { shatter?: ShatterBridge }).shatter;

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

  // The read-only test hook: always the latest state.
  const snapshot = useRef<ShellSnapshot | null>(null);
  snapshot.current = { tabs: tabs.tabs, active: tabs.active, theme, aura, left: panels.left, right: panels.right, mode: settings.mode, port: settings.port };
  useEffect(() => installHook(() => snapshot.current!), []);

  const openSettings = useCallback((section: string | null) => {
    setTabs((s) => openTab(s, { ...SETTINGS_TAB }));
    setFocus(section);
  }, []);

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
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const front = activeTab(tabs);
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
        {panels.left && <Sidebar onAppearance={() => openSettings("appearance")} onSettings={() => openSettings(null)} />}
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
            />
          ) : (
            <EmptyArea />
          )}
        </main>
        {panels.right && (
          <aside className="clip" aria-label="Clipboard" data-testid="clipboard">
            <div className="head">
              <span className="label">Clipboard</span>
              <Icon name="clipboard" size={14} />
            </div>
            <p className="empty">Nothing pinned yet. Pinned clips from every PC in the session show here.</p>
          </aside>
        )}
      </div>
      <footer className="statusbar">
        <span data-testid="status-mode">
          {MODE_NAME[settings.mode]} · port {settings.port}
        </span>
        <span className="grow" />
        <span>{front?.kind === "settings" ? "Settings" : "No session open"}</span>
      </footer>
      <Toasts notice={notice} />
    </div>
  );
}
