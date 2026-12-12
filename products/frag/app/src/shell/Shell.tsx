// The Frag shell (T1): the Collide shell, scaffolded the way Shatter's T1 was, renamed to Frag.
// Header strip: the mark and name, tabs, then on the right the mode pill, Appearance, Settings and the Chat button
// (Grant 2026-12-11: no left panel). Then the viewing area (the empty area or Settings), the right panel (the Frag
// chat) and the status bar. The hook keeps sidebar.left (always false) so its shape stays version 1. Theme and Settings live in prefs.ts (and settings.json in the desktop app). The test hook
// window.__frag.state() is refState.ts (reference/HOOK.md).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, FragMark } from "../ds";
import type { EngineStatus, FragBridge, SettingsPaths, SyncStatus, Thread, ViewCaptureRequest } from "../native/bridge";
import { BROWSER_OFF_DETAIL, PROMPT_CAP } from "../native/engine";
import { DEFAULT_RETENTION_DAYS } from "../native/retention";
import type { Attachment, Engine as ChatEngine } from "../chat/chat";
import { bundledPacks } from "../frag/bundledPacks";
import { buildPrompt, type HistoryLine } from "../frag/prompt";
import { getSubject } from "../frag/subjects";
import { discard, makeLocal } from "../../../../../packages/scope";
import { SettingsTab, TabBar, Toasts, type Notice } from "./parts";
import { applyTheme, loadPrefs, prefersDark, readSettings, savePref, type AuraGround, type Settings, type SettingsInput, type Theme } from "./prefs";
import { installHook, type ShellSnapshot } from "./refState";
import { ChatBubble, ChatPanel, isFocusKey } from "../chat/ChatPanel";
import { SessionView } from "../session/SessionView";
import {
  activateSession,
  activeSession,
  addFile,
  addPage,
  addPhoto,
  addShot,
  closeSession,
  currentItem,
  docTypeOf,
  documentRefOf,
  markRemoved,
  openDocument,
  togglePin,
  firstSessions,
  mergeRestored,
  newId,
  mergeSynced,
  newSharedId,
  hostIdOf,
  newSession,
  restoreSessions,
  select,
  sessionTitle,
  setCapture,
  updateActive,
  updateTab,
  type Session,
  type SessionTab,
  type Sessions,
} from "../session/session";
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
/** T7: an opened file or page whose capture did not arrive (yet) goes without a picture. */
export const VIEW_NOT_SENT = "(no picture of the viewing area was sent: its capture is not ready)";
/** T9: a shot whose file retention removed goes without its picture. */
export const SHOT_REMOVED_NOT_SENT = "(the shot was not sent: its file was removed after the retention days)";
const photoNote = (a: { kind: string; path?: string }) => (a.path ? undefined : a.kind === "file" || a.kind === "page" ? VIEW_NOT_SENT : a.kind === "shot" ? SHOT_REMOVED_NOT_SENT : PHOTO_NOT_SENT);

/** T7: Open file's refusals. */
export const OPEN_FILE_TYPES = "Open file takes images, PDF and Markdown only.";
export const PDF_DESKTOP_ONLY = "PDF files open in the desktop app only. Open the PDF in Frag's desktop app.";
/** T7: how long a PDF or a Markdown file is shown before its capture, so it is drawn (A). */
export const CAPTURE_DELAY_MS = { pdf: 700, markdown: 250 } as const;

/** The standard pack: the fallback when a question's character is missing, unknown or off (T10). */
const DEFAULT_PACK = (() => {
  const p = bundledPacks.find((x) => x.id === "frag");
  if (!p) throw new Error('The standard Frag pack (packs/frag) is missing or broken: Frag cannot build its prompts. Restore packs/frag and rebuild.');
  return p;
})();

/** What the viewing area shows, in words for the prompt. */
export function viewingContext(a: Attachment | undefined): string {
  if (!a) return "The viewing area is empty: nothing is shown and no image comes with this question.";
  if (a.kind === "shot" && a.path) return `${a.name}, a shot of the screen (the image comes with this question).`;
  if (a.kind === "shot") return `${a.name}, a shot of the screen whose file was removed after the retention days; no image comes with this question.`;
  if (a.kind === "file" || a.kind === "page") {
    const what = a.kind === "file" ? "a file opened in Frag's viewing area" : "a web page opened in Frag's viewing area";
    return a.path ? `${a.name}, ${what} (a capture of the viewing area comes with this question).` : `${a.name}, ${what}; no capture of it is ready, so no image comes with this question.`;
  }
  return `${a.name}, a photo; it does not come with this question (only shots are sent yet).`;
}

/** T6: a Shared thread waits in the queue until a Frag host is connected (T7); Run 1 has none (A). */
export const SHARED_TITLE = "Shared: waiting for host (no Frag host is connected yet)";
export const LOCAL_TITLE = "Local: kept on this PC";

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** T7: a Shared tab's badge title: its owner PC and last change (improvement 9), and the host's state (D22).
 *  `sync` undefined = no sync bridge (browser build, older fakes): "waiting for host" as in T6. */
export function sharedBadgeTitle(t: Pick<SessionTab, "ownerPc" | "updatedAt">, sync: SyncStatus | null | undefined): string {
  const base = t.ownerPc && t.updatedAt && !Number.isNaN(Date.parse(t.updatedAt)) ? `Shared · ${t.ownerPc} · ${when(t.updatedAt)}` : null;
  if (sync === undefined) return base ? `${base} · waiting for host` : SHARED_TITLE;
  const b = base ?? "Shared";
  if (sync?.state === "waiting") return `${b} · waiting for host`;
  if (sync?.state === "refused") return `${b} · host refused the access password`;
  return b;
}

const SYNC_NAME = { idle: "Shared: checking…", connected: "Shared: connected", waiting: "Shared: waiting for host", refused: "Shared: host refused the password" } as const;

/** A bridge call that may throw before it returns a promise. */
function attempt<T>(f: () => Promise<T>): Promise<T> {
  try {
    return Promise.resolve(f());
  } catch (e) {
    return Promise.reject(e);
  }
}

/** The chat's engine in the desktop app: buildPrompt (T5) with the chosen subject and pack (T6) to window.frag.engine.ask,
 *  with the shown shot's path (photos have no path, A). The oldest history is dropped first when the prompt would pass the
 *  engine's cap (A). Answers the engine's whole { answer, seen, assumed }. */
const bridgeEngine =
  (b: FragBridge): ChatEngine =>
  async (question, history, attachment, options) => {
    // T10: the chat's chosen character (an enabled pack); anything else is the standard Frag (no character voice, R11).
    const pack = bundledPacks.find((x) => x.id === options?.characterId && x.enabled) ?? DEFAULT_PACK;
    const subject = getSubject(options?.subjectId ?? "general");
    // A shot's file, or the capture of an opened file or page (T7); photos have none.
    const imagePath = attachment?.kind !== "photo" && attachment?.path ? attachment.path : undefined;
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
        (written) => {
          inFlight.current.delete(id);
          if (ended.current.has(id)) return;
          saved.current.set(id, json);
          // T7: the badge names the owner PC and the last change of a Shared thread.
          const w = written as Partial<Thread> | undefined;
          if (w && w.scope === "shared" && typeof w.ownerPc === "string" && typeof w.updatedAt === "string") {
            const { ownerPc, updatedAt } = w;
            setSessions((s) => updateTab(s, id, (x) => (x.ownerPc === ownerPc && x.updatedAt === updatedAt ? x : { ...x, ownerPc: x.ownerPc || ownerPc, updatedAt })));
          }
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
  // T7 review round 1: Shared threads closed here never come back as tabs (the main process keeps them in dismissed.json too).
  const dismissed = useRef(new Set<string>());
  const endSession = (id: string) => {
    const t = sessions.tabs.find((x) => x.id === id);
    if (t?.scope === "shared") {
      dismissed.current.add(t.id);
      dismissed.current.add(hostIdOf(t));
    }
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

  // T7: Open file (an image, a PDF or a Markdown file) and Open web page join the session like a photo and are shown. In the
  // desktop app each is captured into Local/captures (window.frag.view.capture: the file's own picture, or capturePage of the
  // viewing area's rect, never another app's window), and the capture goes with the questions about it.
  const captureFailed = useCallback((e: unknown) => setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) }), []);
  const capture = useCallback(
    (itemId: string, req: ViewCaptureRequest) => {
      const v = bridge()?.view;
      if (!v) return;
      attempt(() => v.capture(req)).then((c) => {
        if (c && typeof c.path === "string" && c.path) setSessions((s) => setCapture(s, itemId, { path: c.path, ...(typeof c.dataUrl === "string" ? { dataUrl: c.dataUrl } : {}) }));
      }, captureFailed);
    },
    [captureFailed],
  );
  const stageRect = (): ViewCaptureRequest["rect"] => {
    const r = document.querySelector('[data-testid="stage"]')?.getBoundingClientRect();
    return { x: Math.round(r?.left ?? 0), y: Math.round(r?.top ?? 0), width: Math.round(r?.width ?? 0), height: Math.round(r?.height ?? 0) };
  };
  const showItem = (f: (x: Sessions) => Sessions) => {
    setSessions(f);
    setTabs((t) => ({ ...t, active: null }));
  };
  /** T9: open a file or page through openDocument; an adopted Shared tab leaves the host queue (review round 1). */
  const intoDocument = (ref: string | null, add: (y: Session) => Session) => (x: Sessions) => {
    const r = openDocument(x, ref, add);
    for (const t of x.tabs) if (t.scope === "shared" && !r.tabs.some((y) => y.id === t.id)) discard(t.id);
    return r;
  };
  // T9 review round 1: retention's daily run deleted capture files: their items become placeholders / lose their path.
  useEffect(() => {
    const v = bridge()?.view;
    if (!v?.onPruned) return;
    let off: (() => void) | undefined;
    try {
      off = v.onPruned((paths) => setSessions((s) => markRemoved(s, Array.isArray(paths) ? paths : [])));
    } catch {
      off = undefined;
    }
    return () => off?.();
  }, []);
  const openFile = (file: File) => {
    const doc = docTypeOf(file);
    if (!doc) {
      setNotice({ tone: "error", text: OPEN_FILE_TYPES });
      return;
    }
    const desktop = !!bridge()?.view;
    if (doc === "pdf" && !desktop) {
      setNotice({ tone: "error", text: PDF_DESKTOP_ONLY });
      return;
    }
    const takenAt = new Date().toISOString();
    const r = new FileReader();
    r.onerror = () => setNotice({ tone: "error", text: `Could not read ${file.name}.` });
    r.onload = () => {
      const result = String(r.result);
      // T9: the file's thread (same name and size) is brought back where there is one (openDocument).
      const ref = documentRefOf({ kind: "file", fileName: file.name, size: file.size });
      const size = file.size;
      if (doc === "markdown") return showItem(intoDocument(ref, (y) => addFile(y, { fileName: file.name, doc, text: result, takenAt, size })));
      if (doc === "pdf") return showItem(intoDocument(ref, (y) => addFile(y, { fileName: file.name, doc, src: result, takenAt, size })));
      const id = newId();
      showItem(intoDocument(ref, (y) => addFile(y, { id, fileName: file.name, doc, dataUrl: result, takenAt, size })));
      capture(id, { kind: "file", name: file.name, dataUrl: result });
    };
    if (doc === "markdown") r.readAsText(file);
    else r.readAsDataURL(file);
  };
  const openPage = (url: string) => {
    const id = newId();
    // T9: the page's thread (same address) is brought back where there is one (openDocument).
    showItem(intoDocument(documentRefOf({ kind: "page", url }), (y) => addPage(y, { id, url, takenAt: new Date().toISOString() })));
    // The main process loads the address in a hidden page of the stage's size and captures that (A).
    if (bridge()?.view) setTimeout(() => capture(id, { kind: "page", name: new URL(url).hostname, url, rect: stageRect() }), 0);
  };

  const front = activeSession(sessions);
  const shown = currentItem(front.session);
  // A PDF or a Markdown file is captured from the viewing area once it has been shown for a moment (only while it is shown).
  const tried = useRef(new Set<string>());
  const viewingArea = activeTab(tabs)?.kind !== "settings";
  useEffect(() => {
    if (!bridge()?.view || !viewingArea || !shown || shown.kind !== "file" || shown.path || (shown.doc !== "pdf" && shown.doc !== "markdown") || tried.current.has(shown.id)) return;
    const item = shown;
    const t = setTimeout(() => {
      tried.current.add(item.id);
      capture(item.id, { kind: "file", name: item.fileName ?? item.name, rect: stageRect() });
    }, CAPTURE_DELAY_MS[item.doc as "pdf" | "markdown"]);
    return () => clearTimeout(t);
  }, [shown, viewingArea, capture]);

  // T7: the Shared threads' sync (window.frag.sync, desktop only): its status for the badges and the status bar, and the
  // threads of other PCs as tabs. Asked on start and on every change the main process reports.
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [synced, setSynced] = useState<Thread[] | null>(null);
  const hasSync = !!bridge()?.sync;
  useEffect(() => {
    const sy = bridge()?.sync;
    if (!sy) return;
    let live = true;
    const refresh = () => {
      attempt(() => sy.status()).then(
        (st) => {
          if (live && st && typeof st === "object") setSyncStatus(st);
        },
        () => undefined,
      );
      attempt(() => sy.list()).then(
        (list) => {
          if (live) setSynced(Array.isArray(list) ? list : []);
        },
        () => undefined,
      );
    };
    refresh();
    let off: (() => void) | undefined;
    try {
      off = sy.onStatus(refresh);
    } catch {
      off = undefined;
    }
    return () => {
      live = false;
      off?.();
    };
  }, []);
  useEffect(() => {
    // After this PC's own threads are listed, so a thread saved here is never a second tab.
    if (!synced || (bridge()?.threads && !restored)) return;
    setSessions((cur) => {
      const next = mergeSynced(cur, synced, dismissed.current);
      // A thread from the host is not written back until it changes here.
      for (const t of next.tabs) if (!cur.tabs.some((x) => x.id === t.id) && canSave(t)) saved.current.set(t.id, JSON.stringify(threadOf(t)));
      return next;
    });
  }, [synced, restored]);

  const sessionTabs: Tab[] = sessions.tabs.map((t) => ({
    id: t.id,
    key: t.id,
    kind: "session",
    title: sessionTitle(t),
    dirty: false,
    badge: t.scope === "shared" ? { label: "Shared", title: sharedBadgeTitle(t, hasSync ? syncStatus : undefined), shared: true } : { label: "Local", title: LOCAL_TITLE, shared: false },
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

  // T11: the folders Settings shows read-only; asked once (desktop only; null in the browser or when the bridge cannot say).
  const [paths, setPaths] = useState<SettingsPaths | null>(null);
  useEffect(() => {
    const st = bridge()?.settings;
    if (typeof st?.paths !== "function") return;
    let live = true;
    let p: Promise<SettingsPaths>;
    try {
      p = st.paths();
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (v) => {
        if (live && v && typeof v.saveLocation === "string" && typeof v.capturesDir === "string") setPaths({ saveLocation: v.saveLocation, capturesDir: v.capturesDir });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const openSettings = useCallback((section: string | null) => {
    setTabs((s) => openTab(s, { ...SETTINGS_TAB }));
    setFocus(section);
  }, []);

  const save = async (next: SettingsInput) => {
    // T9: a save without Keep shots keeps the current one (settings.ts does the same in the desktop app).
    const days = next.retentionDays ?? settings.retentionDays;
    setSettings({ ...next, retentionDays: days });
    // The browser copy leaves the default out, as before T9.
    savePref("settings", (days === DEFAULT_RETENTION_DAYS ? { ...next } : { ...next, retentionDays: days }) as Settings);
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
          <button type="button" className="mode label" data-testid="mode-pill" title={`This PC is the ${MODE_NAME[settings.mode]} (port ${settings.port}). Open Settings`} onClick={() => openSettings("host")}>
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
              engineStatus={engine === "checking" ? { text: "Engine: checking…", detail: "Checking the engine" } : { text: ENGINE_NAME[engine.route], detail: engine.detail }}
              onCheckEngine={checkEngine}
              paths={paths}
              onSetPassword={
                bridge()?.sync?.setPassword
                  ? async (pw) => {
                      try {
                        await bridge()!.sync!.setPassword!(pw);
                        setNotice({ tone: "success", text: "Access password saved" });
                        return true;
                      } catch (e) {
                        setNotice({ tone: "error", text: e instanceof Error ? e.message : String(e) });
                        return false;
                      }
                    }
                  : undefined
              }
            />
          ) : (
            <SessionView
              session={front.session}
              onTakeShot={bridge() ? () => void takeShot() : undefined}
              shooting={shooting}
              onAddPhoto={addPhotoFile}
              onOpenFile={openFile}
              onOpenPage={openPage}
              onSelect={(id) => setSessions((x) => updateActive(x, (y) => select(y, id)))}
              onPin={(id) => setSessions((x) => updateActive(x, (y) => togglePin(y, id)))}
              retentionDays={settings.retentionDays}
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
              viewing={item ? { dataUrl: item.dataUrl, name: item.name, kind: item.kind, path: item.missing ? undefined : item.path } : null}
              engine={chatEngine}
              aiOff={engine !== "checking" && engine.route === "off"}
              attachmentNote={chatEngine ? photoNote : undefined}
              initialMessages={t.initial}
              focusSignal={focusSignal}
              onMessages={(ms) =>
                setSessions((s) =>
                  updateTab(s, t.id, (x) => {
                    // T9 (D7): the first question asked while a file or page is shown ties the thread to that document (first wins, A).
                    const asked = (list: readonly { role: string }[]) => list.filter((m) => m.role === "grant").length;
                    const ref = !x.documentRef && asked(ms) > asked(x.messages) ? documentRefOf(currentItem(x.session)) : null;
                    return { ...x, messages: [...ms], ...(ref ? { documentRef: ref } : {}) };
                  }),
                )
              }
              scope={t.scope}
              onShare={({ includeShots }) => {
                // A "Session n" gets a Shared id unique across PCs at its first Share (review round 1, item 1); the tab and
                // this PC's thread keep their id.
                const sharedId = t.sharedId ?? (/^session-\d+$/.test(t.id) ? newSharedId() : undefined);
                // Queued for the host now (packages/scope share inside threadOf), also without a desktop bridge.
                threadOf({ ...t, scope: "shared", includeShots, ...(sharedId ? { sharedId } : {}) });
                setSessions((s) => updateTab(s, t.id, (x) => ({ ...x, scope: "shared", includeShots, ...(sharedId ? { sharedId } : {}) })));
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
        {hasSync && (
          <span data-testid="status-sync" title={syncStatus?.detail ?? "Checking the Frag host"}>
            {SYNC_NAME[syncStatus?.state ?? "idle"] ?? SYNC_NAME.idle}
            {syncStatus && syncStatus.queued > 0 ? ` · ${syncStatus.queued} queued` : ""}
          </span>
        )}
        <span className="grow" />
        <span data-testid="status-view">{inFront?.kind === "settings" ? "Settings" : `${sessionTitle(front)} · ${shown?.name ?? "No shots"}`}</span>
      </footer>
      <Toasts notice={notice} />
    </div>
  );
}
