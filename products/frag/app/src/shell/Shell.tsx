// The Frag shell (T1): the Collide shell, scaffolded the way Shatter's T1 was, renamed to Frag.
// Header strip: the mark and name, tabs, then on the right the mode pill, Appearance, Settings and the Chat button
// (Grant 2026-12-11: no left panel). Then the viewing area (the empty area or Settings), the right panel (the Frag
// chat) and the status bar. The hook keeps sidebar.left (always false) so its shape stays version 1. Theme and Settings live in prefs.ts (and settings.json in the desktop app). The test hook
// window.__frag.state() is refState.ts (reference/HOOK.md).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, FragMark } from "../ds";
import type { EngineStatus, FragBridge } from "../native/bridge";
import { BROWSER_OFF_DETAIL, PROMPT_CAP } from "../native/engine";
import type { Attachment, Engine as ChatEngine } from "../chat/chat";
import { bundledPacks } from "../frag/bundledPacks";
import { buildPrompt, type HistoryLine } from "../frag/prompt";
import { getSubject } from "../frag/subjects";
import { discard, makeLocal } from "../../../../../packages/scope";
import { SettingsTab, TabBar, Toasts, type Notice } from "./parts";
import { applyTheme, loadPrefs, prefersDark, readSettings, savePref, type AuraGround, type Settings, type Theme } from "./prefs";
import { installHook, type ShellSnapshot } from "./refState";
import { ChatBubble, ChatPanel, isFocusKey } from "../chat/ChatPanel";
import { SessionView } from "../session/SessionView";
import { activateSession, activeSession, addPhoto, addShot, closeSession, currentItem, firstSessions, mergeRestored, newSession, restoreSessions, select, sessionTitle, updateActive, updateTab, type Sessions } from "../session/session";
import { canSave, threadOf } from "../session/thread";
import type { Tab } from "./tabs";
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

/** T4: how often the shell asks the engine again (A). */
export const ENGINE_RECHECK_MS = 60_000;
const ENGINE_NAME = { netting: "Engine: Netting core", claude: "Engine: Claude (this PC)", off: "AI off" } as const;

/** Photos have no file in the captures folder, so they are not sent yet (A, ISSUES): the chat says so under the question. */
export const PHOTO_NOT_SENT = "(the photo was not sent: only shots go to the engine yet)";
const photoNote = (a: { kind: string; path?: string }) => (a.kind === "shot" && a.path ? undefined : PHOTO_NOT_SENT);

/** The standard pack: Frag answers until the character picker (T10). */
const DEFAULT_PACK = (() => {
  const p = bundledPacks.find((x) => x.id === "frag");
  if (!p) throw new Error('The standard Frag pack (packs/frag) is missing or broken: Frag cannot build its prompts. Restore packs/frag and rebuild.');
  return p;
})();

/** What the viewing area shows, in words for the prompt. */
export function viewingContext(a: Attachment | undefined): string {
  if (!a) return "The viewing area is empty: nothing is shown and no image comes with this question.";
  if (a.kind === "shot" && a.path) return `${a.name}, a shot of the screen (the image comes with this question).`;
  return `${a.name}, a photo; it does not come with this question (only shots are sent yet).`;
}

/** T6: a Shared thread waits in the queue until a Frag host is connected (T7); Run 1 has none (A). */
export const SHARED_TITLE = "Shared: waiting for host (no Frag host is connected yet)";
export const LOCAL_TITLE = "Local: kept on this PC";

/** The chat's engine in the desktop app: buildPrompt (T5) with the chosen subject and pack (T6) to window.frag.engine.ask,
 *  with the shown shot's path (photos have no path, A). The oldest history is dropped first when the prompt would pass the
 *  engine's cap (A). Answers the engine's whole { answer, seen, assumed }. */
const bridgeEngine =
  (b: FragBridge): ChatEngine =>
  async (question, history, attachment, options) => {
    const pack = bundledPacks.find((x) => x.id === options?.characterId) ?? DEFAULT_PACK;
    const subject = getSubject(options?.subjectId ?? "general");
    const imagePath = attachment?.kind === "shot" && attachment.path ? attachment.path : undefined;
    const lines: HistoryLine[] = history.filter((m) => !m.pending && !m.error && m.text).map((m) => ({ role: m.role, text: m.text }));
    const make = (h: HistoryLine[]) =>
      buildPrompt({ pack, subject, context: viewingContext(attachment), question, history: h });
    let prompt = make(lines);
    while (prompt.length > PROMPT_CAP && lines.length) {
      lines.shift();
      prompt = make(lines);
    }
    return b.engine.ask(imagePath ? { prompt, imagePath } : { prompt });
  };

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
  // Sessions are the header tabs (Grant 2026-12-11): each keeps its shots, photos and chat until it is closed.
  const [sessions, setSessions] = useState<Sessions>(firstSessions);
  const [shooting, setShooting] = useState(false);
  // T6: threads. `restored` once list() has answered (no session is saved before that). `saved` holds, per session, the last
  // payload the main process confirmed; `inFlight` the one being written (one save per session at a time); `saveTick`
  // re-runs the save pass when a write succeeded, so a change made meanwhile is saved too. A failed save is not marked
  // saved, so the next change tries again.
  const [restored, setRestored] = useState(false);
  const saved = useRef(new Map<string, string>());
  const inFlight = useRef(new Map<string, string>());
  const ended = useRef(new Set<string>());
  const [saveTick, setSaveTick] = useState(0);
  useEffect(() => {
    const th = bridge()?.threads;
    if (!th) return;
    let live = true;
    let p: Promise<unknown>;
    try {
      p = th.list();
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (list) => {
        if (!live) return;
        const r = restoreSessions(Array.isArray(list) ? list : []);
        if (!r) return;
        // What is on disk counts as saved (no write on start).
        for (const t of r.tabs) if (canSave(t)) saved.current.set(t.id, JSON.stringify(threadOf(t)));
        setSessions((cur) => mergeRestored(cur, r));
      },
      () => undefined, // no folder or no answer: start as new
    ).finally(() => {
      if (live) setRestored(true);
    });
    return () => {
      live = false;
    };
  }, []);
  // Ctrl+Shift+F while the chat is collapsed: open it, then focus its message box (the open chat handles the key itself).
  const [focusSignal, setFocusSignal] = useState(0);
  useEffect(() => {
    if (panels.right) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isFocusKey(e)) return;
      e.preventDefault();
      if (e.repeat) return;
      setPanels({ right: true });
      setFocusSignal((n) => n + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panels.right]);
  const saveFailed = useCallback((e: unknown) => setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) }), []);
  // Save every session that changed and has something in it, once nothing is pending (threads.ts adds ownerPc, updatedAt).
  useEffect(() => {
    const th = bridge()?.threads;
    if (!th || !restored) return;
    for (const t of sessions.tabs) {
      if (!canSave(t) || inFlight.current.has(t.id)) continue;
      const payload = threadOf(t);
      const json = JSON.stringify(payload);
      if (saved.current.get(t.id) === json) continue;
      inFlight.current.set(t.id, json);
      const id = t.id;
      let p: Promise<unknown>;
      try {
        p = th.save(payload);
      } catch (e) {
        p = Promise.reject(e);
      }
      p.then(
        () => {
          inFlight.current.delete(id);
          if (ended.current.has(id)) return;
          saved.current.set(id, json);
          setSaveTick((n) => n + 1); // a change made while this was written is saved now
        },
        (e: unknown) => {
          inFlight.current.delete(id); // not marked saved: the next change tries again
          saveFailed(e);
        },
      );
    }
  }, [sessions, restored, saveTick, saveFailed]);
  /** Closing a session tab ends it (Grant 2026-12-11): a saved thread is kept on disk, marked closed, and not restored (A);
   *  it leaves the host queue (packages/scope discard). */
  const endSession = (id: string) => {
    const t = sessions.tabs.find((x) => x.id === id);
    const th = bridge()?.threads;
    if (t && th && (saved.current.has(id) || inFlight.current.has(id))) {
      ended.current.add(id);
      saved.current.delete(id);
      th.save({ ...threadOf(t), closed: true }).catch(saveFailed);
    }
    discard(id);
    setSessions((s) => closeSession(s, id));
  };
  // T4: the engine's route; "checking" until the first answer (the chat keeps Send then). No bridge = the browser build.
  const [engine, setEngine] = useState<EngineStatus | "checking">(() => (bridge()?.engine ? "checking" : { route: "off", detail: BROWSER_OFF_DETAIL }));
  const engineLive = useRef(true);
  // Only the latest check's answer is shown (a slow older one never overwrites a newer one); the 60 s tick skips while one runs.
  const engineSeq = useRef(0);
  const engineBusy = useRef(0);
  const checkEngine = useCallback(() => {
    const e = bridge()?.engine;
    if (!e) return;
    const seq = ++engineSeq.current;
    engineBusy.current++;
    const apply = (s: EngineStatus) => {
      if (engineLive.current && seq === engineSeq.current) setEngine(s);
    };
    let p: Promise<EngineStatus>;
    try {
      p = e.status();
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(
      (s) => apply(s && typeof s === "object" && (s.route === "netting" || s.route === "claude" || s.route === "off") ? s : { route: "off", detail: "AI off" }),
      (err: unknown) => apply({ route: "off", detail: err instanceof Error ? err.message : String(err) }),
    ).finally(() => {
      engineBusy.current--;
    });
  }, []);
  // Checked on start and every 60 s (A); a Settings save checks again (save below).
  useEffect(() => {
    engineLive.current = true;
    checkEngine();
    const t = setInterval(() => {
      if (engineBusy.current === 0) checkEngine();
    }, ENGINE_RECHECK_MS);
    return () => {
      engineLive.current = false;
      clearInterval(t);
    };
  }, [checkEngine]);
  const chatEngine = useMemo(() => {
    const b = bridge();
    return b?.engine ? bridgeEngine(b) : undefined;
  }, []);

  // Each shot (Take shot or the Frag circle) is added to the session and shown; the chat opens. Nothing is sent yet.
  useEffect(() => {
    const stop = bridge()?.snap?.onTaken((s) => {
      setSessions((x) => updateActive(x, (y) => addShot(y, { dataUrl: s.dataUrl, path: s.path, takenAt: s.takenAt })));
      setTabs((t) => ({ ...t, active: null }));
      setPanels({ right: true });
    });
    return () => stop?.();
  }, []);

  const takeShot = async () => {
    const b = bridge();
    if (!b || shooting) return;
    setShooting(true);
    try {
      await b.snap.take();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setShooting(false);
    }
  };

  const addPhotoFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setNotice({ tone: "error", text: "Add photo takes images only (PNG, JPG, …)." });
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      setSessions((x) => updateActive(x, (y) => addPhoto(y, { dataUrl: String(r.result), fileName: file.name, takenAt: new Date().toISOString() })));
      setTabs((t) => ({ ...t, active: null }));
    };
    r.onerror = () => setNotice({ tone: "error", text: `Could not read ${file.name}.` });
    r.readAsDataURL(file);
  };

  const front = activeSession(sessions);
  const shown = currentItem(front.session);
  const sessionTabs: Tab[] = sessions.tabs.map((t) => ({
    id: t.id,
    key: t.id,
    kind: "session",
    title: sessionTitle(t),
    dirty: false,
    badge: t.scope === "shared" ? { label: "Shared", title: SHARED_TITLE, shared: true } : { label: "Local", title: LOCAL_TITLE, shared: false },
  }));
  const isSession = (id: string) => sessions.tabs.some((t) => t.id === id);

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
      checkEngine();
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const inFront = activeTab(tabs);
  return (
    <div className="app" data-testid="shell">
      <header className="topbar">
        <span className="brand">
          <FragMark size={28} />
          <span className="word">Frag</span>
        </span>
        <TabBar
          tabs={[...sessionTabs, ...tabs.tabs]}
          active={tabs.active ?? sessions.active}
          onActivate={(id) => {
            if (isSession(id)) {
              setSessions((s) => activateSession(s, id));
              setTabs((s) => ({ ...s, active: null }));
            } else setTabs((s) => activateTab(s, id));
          }}
          onClose={(id) => (isSession(id) ? endSession(id) : setTabs((s) => closeTab(s, id)))}
          onNew={() => {
            setSessions(newSession);
            setTabs((s) => ({ ...s, active: null }));
          }}
        />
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
          {inFront?.kind === "settings" ? (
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
            <SessionView
              session={front.session}
              onTakeShot={bridge() ? () => void takeShot() : undefined}
              shooting={shooting}
              onAddPhoto={addPhotoFile}
              onSelect={(id) => setSessions((x) => updateActive(x, (y) => select(y, id)))}
            />
          )}
        </main>
        {/* One chat per session, kept mounted so collapsing or switching tabs never loses a conversation. */}
        {sessions.tabs.map((t) => {
          const item = t.id === front.id ? shown : currentItem(t.session);
          return (
            <ChatPanel
              key={t.key}
              hidden={!panels.right || t.id !== front.id}
              onCollapse={() => setPanels({ right: false })}
              viewing={item ? { dataUrl: item.dataUrl, name: item.name, kind: item.kind, path: item.path } : null}
              engine={chatEngine}
              aiOff={engine !== "checking" && engine.route === "off"}
              attachmentNote={chatEngine ? photoNote : undefined}
              initialMessages={t.initial}
              focusSignal={focusSignal}
              onMessages={(ms) => setSessions((s) => updateTab(s, t.id, (x) => ({ ...x, messages: [...ms] })))}
              scope={t.scope}
              onShare={({ includeShots }) => {
                // Queued for the host now (packages/scope share inside threadOf), also without a desktop bridge.
                threadOf({ ...t, scope: "shared", includeShots });
                setSessions((s) => updateTab(s, t.id, (x) => ({ ...x, scope: "shared", includeShots })));
              }}
              onMakeLocal={() => {
                makeLocal({ id: t.id });
                setSessions((s) => updateTab(s, t.id, (x) => ({ ...x, scope: "local", includeShots: false })));
              }}
            />
          );
        })}
        {/* In the desktop app the circle is its own window, shown while Frag is minimized; in a browser it sits here. */}
        {!panels.right && !bridge() && <ChatBubble onOpen={() => setPanels({ right: true })} />}
      </div>
      <footer className="statusbar">
        <span data-testid="status-mode">
          {MODE_NAME[settings.mode]} · port {settings.port}
        </span>
        <span data-testid="status-engine" title={engine === "checking" ? "Checking the engine" : engine.detail}>
          {engine === "checking" ? "Engine: checking…" : ENGINE_NAME[engine.route]}
        </span>
        <span className="grow" />
        <span data-testid="status-view">{inFront?.kind === "settings" ? "Settings" : `${sessionTitle(front)} · ${shown?.name ?? "No shots"}`}</span>
      </footer>
      <Toasts notice={notice} />
    </div>
  );
}
