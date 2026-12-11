// The Frag shell (T1): the Collide shell, scaffolded the way Shatter's T1 was, renamed to Frag.
// Header strip: the mark and name, tabs, then on the right the mode pill, Appearance, Settings and the Chat button
// (Grant 2026-12-11: no left panel). Then the viewing area (the empty area or Settings), the right panel (the Frag
// chat) and the status bar. The hook keeps sidebar.left (always false) so its shape stays version 1. Theme and Settings live in prefs.ts (and settings.json in the desktop app). The test hook
// window.__frag.state() is refState.ts (reference/HOOK.md).
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, FragMark } from "../ds";
import type { FragBridge } from "../native/bridge";
import { EmptyArea, SettingsTab, TabBar, Toasts, type Notice } from "./parts";
import { applyTheme, loadPrefs, prefersDark, readSettings, savePref, type AuraGround, type Settings, type Theme } from "./prefs";
import { installHook, type ShellSnapshot } from "./refState";
import { ChatBubble, ChatPanel } from "../chat/ChatPanel";
import type { Attachment } from "../chat/chat";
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
const MODE_NAME = { host: "Frag host", connected: "Connected PC" } as const;

/** window.frag in the desktop app; undefined in a browser. */
const bridge = (): FragBridge | undefined => (window as unknown as { frag?: FragBridge }).frag;

export function Shell() {
  const [prefs] = useState(loadPrefs);
  const [theme, setTheme] = useState<Theme>(prefs.theme);
  const [aura, setAura] = useState<AuraGround>(prefs.aura);
  const [settings, setSettings] = useState<Settings>(prefs.settings);
  const [panels, setPanels] = useState(() => ({ right: !isPhone() }));
  const [tabs, setTabs] = useState<TabsState>(noTabs);
  const [focus, setFocus] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [attachment, setAttachment] = useState<Attachment | null>(null);

  // The Frag circle (desktop app): each snapshot opens the chat with the snapshot attached; nothing is sent yet.
  useEffect(() => {
    const stop = bridge()?.snap?.onTaken((s) => {
      setAttachment({ dataUrl: s.dataUrl, path: s.path, takenAt: s.takenAt });
      setPanels({ right: true });
    });
    return () => stop?.();
  }, []);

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
  snapshot.current = { tabs: tabs.tabs, active: tabs.active, theme, aura, left: false, right: panels.right, mode: settings.mode, port: settings.port };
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
        <span className="brand">
          <FragMark size={28} />
          <span className="word">Frag</span>
        </span>
        <TabBar tabs={tabs.tabs} active={tabs.active} onActivate={(id) => setTabs((s) => activateTab(s, id))} onClose={(id) => setTabs((s) => closeTab(s, id))} />
        <span className="topend">
          <button type="button" className="mode label" data-testid="mode-pill" title={`This PC is the ${MODE_NAME[settings.mode]} (port ${settings.port}). Open Settings`} onClick={() => openSettings("computer")}>
            <span className="dot" />
            {MODE_NAME[settings.mode]}
          </button>
          <button type="button" className="paneltog" style={{ marginBottom: 0 }} aria-label="Appearance" title="Appearance" onClick={() => openSettings("appearance")}>
            <Icon name="palette" />
          </button>
          <button type="button" className="paneltog" style={{ marginBottom: 0 }} aria-label="Settings" title="Settings" onClick={() => openSettings(null)}>
            <Icon name="settings" />
          </button>
          <button
            type="button"
            className="paneltog"
            style={{ marginBottom: 0 }}
            aria-label="Show or hide chat"
            title="Show or hide chat"
            aria-pressed={panels.right}
            onClick={() => setPanels((p) => ({ ...p, right: !p.right }))}
          >
            <Icon name="panel-right" />
          </button>
        </span>
      </header>
      <div className="rowbody">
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
        {panels.right ? (
          <ChatPanel onCollapse={() => setPanels({ right: false })} attachment={attachment} onClearAttachment={() => setAttachment(null)} />
        ) : (
          // In the desktop app the circle is its own always-on-top window (Overlay); in a browser it sits here.
          !bridge() && <ChatBubble onOpen={() => setPanels({ right: true })} />
        )}
      </div>
      <footer className="statusbar">
        <span data-testid="status-mode">
          {MODE_NAME[settings.mode]} · port {settings.port}
        </span>
        <span className="grow" />
        <span>{front?.kind === "settings" ? "Settings" : "No file open"}</span>
      </footer>
      <Toasts notice={notice} />
    </div>
  );
}
