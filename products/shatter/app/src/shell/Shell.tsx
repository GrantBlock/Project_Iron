// The Shatter shell (T1): the layout of design/screens screen 1 (Main) and 1c (Focus), from the Collide shell.
// Header strip: left panel button, the mark and name, tabs, the mode pill, the Clipboard button. Then the left panel
// (Sessions), the viewing area (the empty session area or Settings) and the right panel (Clipboard, empty until T5),
// and the status bar. Theme and Settings live in prefs.ts (and settings.json in the desktop app). The test hook
// window.__shatter.state() is refState.ts (reference/HOOK.md).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Icon, ShatterMark } from "../ds";
import type { CollideFoldersState, FragSettings, RuntimeStatus, ShatterBridge, VpnSnapshot, VpnState } from "../native/bridge";
import { defaultName, sortForList, type Session, type SessionPatch } from "../native/session";
import { EmptyArea, SessionArea, SettingsTab, TabBar, Toasts, type Notice } from "./parts";
import { applyTheme, loadClipPrefs, loadHandoffPrefs, loadPrefs, loadRemotePrefs, prefersDark, readClipPrefs, readSettings, saveClipPrefs, saveHandoffPrefs, savePref, saveRemotePrefs, type AuraGround, type ClipPrefs, type HandoffPrefs, type RemotePrefs, type Settings, type Theme } from "./prefs";
import { capturedReply, loadSummariesBackend, mergeSummaries, sessionSummaries, type SummariesBackend } from "./summaries";
import { SummaryPanel } from "./SummaryPanel";
import { DRAFT_SUMMARY_REQUEST, type Summary } from "../native/summary";
import type { UnsortedRow } from "../native/bridge";
import { installHook, type ShellSnapshot } from "./refState";
import { applyEvent, pickBackend } from "./sessions";
import { Sidebar } from "./Sidebar";
import { loadVpnBackend, VPN_OFF, type VpnBackend } from "./vpn";
import { dropClip, hookRow, loadClipsBackend, mergeClips, sessionClips, transfersOf, type ClipsBackend, type PeerClip } from "./clips";
import { RightSidebar } from "./ClipList";
import type { Clip } from "../native/clip";
import type { LocalClip } from "../native/clipboard/types";
import { activateTab, activeTab, closeTab, noTabs, openTab, patchTab, type Tab, type TabsState } from "./tabs";
import { primaryShortcut, shortcutHealth, type Shortcut } from "../native/shortcut";
import { isWebUrl } from "../native/shortcuts/paths";
import { sessionMarkdown } from "../native/shortcuts/markdown";
import { loadOpener, type ShortcutOpener } from "./shortcuts";
import { ShortcutsPanel } from "./ShortcutsPanel";
import { ViewingArea } from "./ViewingArea";
import { appKey, frameFor, loadFrames, saveFrames, setFrame, type DeviceFrame } from "./frames";
import { VIEWER_NONE, VNC_NONE, type RefViewer, type RefVnc } from "./refState";
import { VncView, type VncStatus } from "./VncView";
import { pickVnc } from "./vnc";
import { defaultVncPort, formatVncTarget, parseVncTarget } from "../native/vnc/target";
import { addSavedPort, connectionFor, portShortcut, portShortcutId, type PortConnection } from "../native/ports/parse";
import { loadSavedPorts, saveSavedPorts, type SavedPorts } from "./prefs";
import { loadPortsBackend, type PortsBackend } from "./ports";
import { NewVncDialog, OpenPortDialog, type ScannedNode } from "./OpenPort";
import { isLoopbackNode, parseChatRef, sortChats, type SavedChat } from "../native/savedChat";
import { checkChatInput, loadChatsBackend, newChatId, type ChatInput, type ChatsBackend } from "./savedChats";
import { SaveChatDialog, SavedChatsRegion, type ChatNote } from "./SavedChats";
import { buildUrl, loadBuildsBackend, type BuildsBackend } from "./builds";
import { BuildsPanel } from "./BuildsPanel";
import type { BuildApp, BuildsStatus } from "../native/bridge";
import { BUILDS_NONE, type RefBuilds } from "./refState";
import { FragSidebarParts, fragStale, useFragAdapter } from "../frag/FragAdapter";
import { loadCollideBackend, type CollideBackend, type CollideOpened, type CollideRef } from "../collide/backend";
import { baseName, fileKind } from "../collide/files";
import type { CollideLive, PreparedCollide } from "../collide/CollideTab";

/** S2: Collide's editor (and its packages) load with the first Collide tab, not with the shell. */
const CollideTab = lazy(() => import("../collide/CollideTab"));

/** T8: a VNC view's status before its first frame. */
const VNC_START: VncStatus = { state: "connecting", frames: 0, fullscreen: false, barHidden: false };
/** T7 web view or T8 VNC view of a session (for a VNC view `url` is its host:port). T9: a PortConnection's view
 *  carries its own stand-in shortcut (`conn`), never saved in shortcuts.json. */
type ViewEntry = { kind?: "web" | "vnc" | "collide"; shortcutId: string; url: string; port?: number; opened?: number; shortcut?: Shortcut; conn?: boolean; collide?: CollideView };
/** S2: a Collide tab is the session's one view (kind "collide"): the file as opened (then as saved) and its editor session. */
type CollideView = { file: CollideOpened; prepared: PreparedCollide };

/** The phone layout (shell.css): the side panels start hidden there and open over the viewing area (A). */
export const PHONE_QUERY = "(max-width: 820px)";
const isPhone = () => {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
  } catch {
    return false;
  }
};

/** S13: the session a build opens in when no session is in front (A). */
export const DEMOS_SESSION = "Project Iron demos";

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
  // T5: this PC's Copies of the session in front, the sections' collapse and the Pull panel; the clip limits.
  const [copies, setCopies] = useState<LocalClip[]>([]);
  const [copiesTick, setCopiesTick] = useState(0);
  const [collapsed, setCollapsed] = useState({ clipboard: false, copies: false });
  // The Pull panel is open for one session; switching sessions closes it.
  const [pullFor, setPullFor] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerClip[]>([]);
  const [peersLoading, setPeersLoading] = useState(false);
  const [clipPrefs, setClipPrefs] = useState<ClipPrefs>(loadClipPrefs);
  // T6: summaries (desktop: the host's, through main; dev browser with ?fake: the test door), the inbox's Unsorted
  // files and Grant's hand-off inputs.
  const [summariesBackend, setSummariesBackend] = useState<SummariesBackend | null>(null);
  const [allSummaries, setAllSummaries] = useState<Summary[]>([]);
  const [unsorted, setUnsorted] = useState<UnsortedRow[]>([]);
  const [handoff, setHandoff] = useState<HandoffPrefs>(loadHandoffPrefs);
  // T7: each session's shortcuts (saved order), the web view open per session, Control (never remembered), stale.
  const [opener, setOpener] = useState<ShortcutOpener | null>(null);
  const [shortcutsBy, setShortcutsBy] = useState<Record<string, Shortcut[]>>({});
  const loadedShortcuts = useRef(new Map<string, string>());
  const [views, setViews] = useState<Record<string, ViewEntry>>({});
  // T8: embedded VNC (desktop: main's pipe; dev browser with ?fake: noVNC's own WebSocket), Grant's Remote viewing
  // inputs, the view's status and Fit (default on, every open).
  const [vncBackend] = useState(() => pickVnc(window.location.search, bridge()));
  const [remote, setRemote] = useState<RemotePrefs>(loadRemotePrefs);
  const [vncStatus, setVncStatus] = useState<VncStatus>(VNC_START);
  const [fit, setFit] = useState(true);
  const vncOpens = useRef(0);
  const [control, setControl] = useState(false);
  /** S14: device frames per app, read once from localStorage["shatter.frames"] and saved on each choice. */
  const [frames, setFrames] = useState<Record<string, DeviceFrame>>(() => loadFrames());
  const [stalled, setStalled] = useState(false);
  const [staleSince, setStaleSince] = useState<string | null>(null);
  // T9: Open port (desktop: main scans and checks; dev browser with ?fake / ?fakeVpn=1: the real scanner over a fake
  // net), the saved ports, each session's PortConnections, the dialogs, the scans (latest per node, first scan first).
  const [portsBackend, setPortsBackend] = useState<PortsBackend | null>(null);
  const [savedPorts, setSavedPorts] = useState<SavedPorts>(loadSavedPorts);
  const [portConns, setPortConns] = useState<Record<string, PortConnection[]>>({});
  const [portDialog, setPortDialog] = useState<"open-port" | "new-vnc" | null>(null);
  const [scanned, setScanned] = useState<ScannedNode[]>([]);
  const [scanning, setScanning] = useState<string[]>([]);
  const [lastSession, setLastSession] = useState<string | null>(null);
  // T10: saved chats (desktop: saved-chats.json on the host; browser: localStorage), per session; the Save chat
  // dialog; the note under the list (what the last Open did, or why it was refused).
  const [chatsBackend, setChatsBackend] = useState<ChatsBackend | null>(null);
  const [chatsBy, setChatsBy] = useState<Record<string, SavedChat[]>>({});
  const [chatDialog, setChatDialog] = useState(false);
  const [chatNote, setChatNote] = useState<ChatNote | null>(null);
  // S13: this PC's demo launcher (desktop: main's client; dev browser with ?fake: the in-page fake), its last answer
  // for the hook, and the Open that waits for the "Project Iron demos" session.
  const [buildsBackend, setBuildsBackend] = useState<BuildsBackend | null>(null);
  const [builds, setBuilds] = useState<RefBuilds>(BUILDS_NONE);
  // S16: the launcher's last rows with their ports, for Frag's label of a demo app's web view.
  const [buildRows, setBuildRows] = useState<readonly { name: string; port: number }[]>([]);
  const demosPending = useRef<Promise<Session> | null>(null);
  // S2: Collide tabs (desktop: main's checked files; dev browser with ?fake: the test door), the hook's reader of the one in
  // front, and the newest open (an older open that answers late is dropped).
  const [collideBackend, setCollideBackend] = useState<CollideBackend | null>(null);
  const collideLive = useRef<(() => CollideLive) | null>(null);
  const collideOpens = useRef(0);
  // The session whose Collide open is under way: its current Collide tab steps aside until the new one (or the error) is there.
  const [collidePending, setCollidePending] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let stop = () => undefined as void;
    let loaded: ShortcutOpener | null = null;
    loadOpener(window.location.search, bridge())
      .then((o) => {
        loaded = o;
        if (!live) return o.close();
        setOpener(o);
        stop = o.onStalled(setStalled);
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
    let loaded: PortsBackend | null = null;
    loadPortsBackend(window.location.search, bridge())
      .then((b) => {
        loaded = b;
        if (!live) return b.close();
        setPortsBackend(b);
        // `shatter open-port`: main checked the node and kept it for the session in front.
        stop = b.onOpen((e) => void cliOpen.current(e));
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
    let loaded: BuildsBackend | null = null;
    loadBuildsBackend(window.location.search, bridge())
      .then((b) => {
        loaded = b;
        if (!live) return b?.close?.();
        b?.activate?.();
        setBuildsBackend(b);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      loaded?.close?.();
    };
  }, []);

  useEffect(() => {
    let live = true;
    loadCollideBackend(window.location.search, bridge())
      .then((b) => {
        if (!live) return;
        setCollideBackend(b);
        // Warm the editor's module, so the first Collide tab opens without waiting for it.
        if (b) void import("../collide/CollideTab").catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    let loaded: ChatsBackend | null = null;
    loadChatsBackend(window.location.search, bridge())
      .then((b) => {
        loaded = b;
        if (!live) return b.close();
        b.activate?.();
        setChatsBackend(b);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      loaded?.close();
    };
  }, []);

  useEffect(() => {
    let live = true;
    let stop = () => undefined as void;
    let loaded: SummariesBackend | null = null;
    loadSummariesBackend(window.location.search, bridge())
      .then((b) => {
        loaded = b;
        if (!live) return b.close();
        setSummariesBackend(b);
        const stops = [b.onAdded((x) => setAllSummaries((l) => mergeSummaries(l, [x]))), b.onUnsorted(setUnsorted)];
        stop = () => stops.forEach((f) => f());
        b.unsorted().then((rows) => live && setUnsorted(rows), () => undefined);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      stop();
      loaded?.close();
    };
  }, []);

  useEffect(() => {
    bridge()
      ?.clipboard?.limits()
      .then((l) => setClipPrefs(readClipPrefs(l)))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    bridge()
      ?.collide?.folders()
      .then(setFolders)
      .catch(() => undefined);
  }, []);

  // S6: Settings → Frag (frag.json per PC, desktop only). After a save the engine's status is asked again at once.
  const [fragSettings, setFragSettings] = useState<FragSettings | null>(null);
  useEffect(() => {
    bridge()
      ?.frag?.settings()
      .then(setFragSettings)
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
        const stops = [b.subscribe((c) => setClips((l) => mergeClips(l, [c]))), b.onRemoved((e) => setClips((l) => dropClip(l, e.id))), b.onCopiesChanged(() => setCopiesTick((n) => n + 1))];
        stop = () => stops.forEach((f) => f());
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

  // T7: each session's shortcuts, read again when the session changed (saving shortcuts moves its lastActivity).
  useEffect(() => {
    const seen = loadedShortcuts.current;
    const ids = new Set(sessionList.map((x) => x.id));
    for (const id of [...seen.keys()]) if (!ids.has(id)) seen.delete(id);
    setShortcutsBy((m) => (Object.keys(m).every((id) => ids.has(id)) ? m : Object.fromEntries(Object.entries(m).filter(([id]) => ids.has(id)))));
    for (const x of sessionList) {
      if (seen.get(x.id) === x.lastActivity) continue;
      seen.set(x.id, x.lastActivity);
      backend
        .shortcuts(x.id)
        .then((list) => setShortcutsBy((m) => ({ ...m, [x.id]: list })))
        .catch(() => undefined);
    }
  }, [backend, sessionList]);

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

  // T6: the summaries of the session in front.
  useEffect(() => {
    if (!summariesBackend || !frontId) return;
    let live = true;
    summariesBackend
      .list(frontId)
      .then((l) => {
        if (live) setAllSummaries((all) => mergeSummaries(all, l));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [summariesBackend, frontId]);
  const frontSummaries = useMemo(() => sessionSummaries(allSummaries, frontId), [allSummaries, frontId]);

  // T10: the saved chats of the session in front, read again when it changed (another PC may have saved one).
  const frontActivity = frontSession?.lastActivity ?? null;
  useEffect(() => {
    setChatNote(null);
  }, [frontId]);
  useEffect(() => {
    if (!chatsBackend || !frontId) return;
    let live = true;
    chatsBackend.list(frontId).then(
      (l) => {
        if (live) setChatsBy((m) => ({ ...m, [frontId]: l }));
      },
      (e: unknown) => {
        if (!live) return;
        setChatsBy((m) => ({ ...m, [frontId]: [] }));
        setChatNote({ tone: "alert", text: message(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [chatsBackend, frontId, frontActivity]);
  const frontChats = useMemo(() => (frontId ? sortChats(chatsBy[frontId] ?? []) : []), [chatsBy, frontId]);

  // T7: the web view of the session in front; Control is never remembered (another tab, or a new open, is View only).
  const frontShortcuts = useMemo(() => (frontId ? (shortcutsBy[frontId] ?? []) : []), [shortcutsBy, frontId]);
  const frontViewRaw = frontId ? views[frontId] : undefined;
  const frontViewShortcut = frontViewRaw ? (frontViewRaw.shortcut ?? frontShortcuts.find((x) => x.id === frontViewRaw.shortcutId) ?? null) : null;
  const frontView = frontViewRaw && frontViewShortcut ? { ...frontViewRaw, shortcut: frontViewShortcut } : null;
  const stale = !!frontView && (stalled || vpn.state === "dropped");
  useEffect(() => {
    setControl(false);
    setStalled(false);
  }, [frontId, frontView?.url]);
  // "Last frame at" belongs to the view in front: a new view (or another session's) starts its own time.
  useEffect(() => {
    if (stale) {
      setControl(false);
      setStaleSince(new Date().toISOString());
    } else setStaleSince(null);
  }, [stale, frontId, frontView?.url]);
  const frontVnc = frontView?.kind === "vnc" ? frontView : null;
  // S14: the device frame of the web view in front, per app (origin + first path segment), kept in shatter.frames.
  const frontAppKey = frontView && !frontVnc ? appKey(frontView.url) : null;
  const frontFrame: DeviceFrame = frontView && !frontVnc ? frameFor(frames, frontAppKey) : "fit";
  const chooseFrame = useCallback(
    (f: DeviceFrame) => {
      if (!frontAppKey) return;
      const next = setFrame(frames, frontAppKey, f);
      setFrames(next);
      saveFrames(next);
    },
    [frames, frontAppKey],
  );
  // S2: the Collide tab of the session in front (it replaced any web or VNC view of that session).
  const frontCollideEntry = frontViewRaw?.kind === "collide" ? frontViewRaw : null;
  const frontCollide = frontCollideEntry?.collide ?? null;
  const viewer: RefViewer = frontCollide
    ? {
        mode: "control",
        shortcut: null,
        stale: false,
        staleSince: null,
        frame: "fit",
        kind: "collide",
        get collide() {
          const l = collideLive.current?.() ?? { dirty: false, shapes: 0, text: null };
          const f = frontCollide.file;
          return { name: f.name, file: f.file, format: f.format, dirty: l.dirty, shapes: l.shapes, text: l.text };
        },
      }
    : frontView ? { mode: control ? "control" : "view-only", shortcut: frontView.conn ? null : frontView.shortcutId, stale, staleSince: stale ? staleSince : null, frame: frontFrame } : VIEWER_NONE;
  const vncKey = frontVnc ? `${frontId}:${frontVnc.opened ?? 0}` : null;
  useEffect(() => {
    setVncStatus(VNC_START);
  }, [vncKey]);
  const vncHook: RefVnc = frontVnc ? { state: vncStatus.state, target: frontVnc.url, viewOnly: !control, fit, fullscreen: vncStatus.fullscreen, frames: vncStatus.frames, barHidden: vncStatus.barHidden } : VNC_NONE;
  // T8b: Frag in the right sidebar (desktop app only): the view in front is what it captures.
  const sessionIds = useMemo(() => sessionList.map((x) => x.id), [sessionList]);
  const frag = useFragAdapter({
    sessionIds,
    session: frontSession ? { id: frontSession.id, name: frontSession.name } : null,
    view: frontSession && frontView ? { kind: frontView.kind ?? "web", url: frontView.url, title: frontView.shortcut.label } : frontSession && frontCollide ? { kind: "collide", url: frontCollide.file.file, title: frontCollide.file.name } : null,
    // A VNC view that is not connected has no live picture either (the banner and Control keep using `stale`).
    stale: fragStale(stale, frontVnc ? vncStatus.state : null),
    builds: buildRows,
    // S6: the status is asked again every 30 s only while the right sidebar is shown.
    sidebarShown: panels.right,
  });
  const fragRefresh = frag?.refresh;
  const saveFrag = async (v: FragSettings) => {
    const b = bridge();
    if (!b?.frag) return;
    try {
      setFragSettings(await b.frag.saveSettings(v));
      setNotice({ tone: "success", text: "Settings saved" });
      // A Netting host coming up or going away changes the route now, not at the next 30 s refresh.
      fragRefresh?.();
    } catch (e) {
      fail(e);
    }
  };
  const resumable = useMemo(() => new Set(Object.entries(shortcutsBy).filter(([, l]) => l.length > 0).map(([id]) => id)), [shortcutsBy]);

  // T5: this PC's Copies of the session in front, listed again whenever they change.
  useEffect(() => {
    if (!clipsBackend || !frontId) {
      setCopies([]);
      return;
    }
    let live = true;
    clipsBackend
      .copies(frontId)
      .then((l) => {
        if (live) setCopies(l);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clipsBackend, frontId, copiesTick]);

  // T5: while the Pull panel is open it lists the other PCs' previews of the session in front.
  const pullOpen = !!frontId && pullFor === frontId;
  useEffect(() => {
    if (!pullOpen || !clipsBackend || !frontId) {
      setPeers([]);
      return;
    }
    let live = true;
    setPeersLoading(true);
    clipsBackend
      .peerClips(frontId)
      .then((l) => {
        if (live) setPeers(l);
      })
      .catch((e: unknown) => {
        if (live) fail(e);
      })
      .finally(() => {
        if (live) setPeersLoading(false);
      });
    return () => {
      live = false;
    };
  }, [pullOpen, clipsBackend, frontId, fail]);

  const writeText = async (text: string | null) => {
    if (text === null) {
      setNotice({ tone: "error", text: "Only text and Markdown clips can be copied from here for now." });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: "success", text: "Copied" });
    } catch (e) {
      fail(e);
    }
  };
  const cb = (): ClipsBackend => {
    if (!clipsBackend) throw new Error("Shatter's clipboard is not ready yet. Try again in a moment.");
    return clipsBackend;
  };
  const clipAction = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (e) {
      fail(e);
    }
  };
  const pin = (c: LocalClip) =>
    void clipAction(async () => {
      const pinned = await cb().pin(c.id);
      setClips((l) => mergeClips(l, [pinned]));
      setCopiesTick((n) => n + 1);
    });
  const unpin = (c: Clip) =>
    void clipAction(async () => {
      await cb().unpin(c.sessionId, c.id);
      setClips((l) => dropClip(l, c.id));
    });
  const pull = (r: PeerClip) =>
    void clipAction(async () => {
      await cb().pull(r.clip.sessionId, r.pc, r.clip.id);
      setCopiesTick((n) => n + 1);
      setNotice({ tone: "success", text: `Pulled from ${r.pc}` });
    });

  const copyText = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: "success", text: "Copied" });
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const saveSummary = async (body: string): Promise<boolean> => {
    if (!frontId) return false;
    try {
      if (!summariesBackend) throw new Error("Shatter's summaries are not ready yet. Try again in a moment.");
      const s = await summariesBackend.add(frontId, { body, source: "pasted" });
      setAllSummaries((l) => mergeSummaries(l, [s]));
      setNotice({ tone: "success", text: `Summary saved to ${s.savedTo}` });
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const viewSummary = async (s: Summary): Promise<string> => {
    try {
      if (!summariesBackend) throw new Error("Shatter's summaries are not ready yet. Try again in a moment.");
      return await summariesBackend.body(s.sessionId, s.id);
    } catch (e) {
      fail(e);
      throw e;
    }
  };
  const saveHandoff = (next: HandoffPrefs) => {
    setHandoff(next);
    saveHandoffPrefs(next);
    setNotice({ tone: "success", text: "Settings saved" });
  };
  const frontCopies = useMemo(() => (frontId ? copies.filter((c) => c.sessionId === frontId) : []), [copies, frontId]);
  const captured = useMemo(() => {
    const c = capturedReply(frontCopies);
    return c && c.text ? { id: c.id, text: c.text, name: c.name } : null;
  }, [frontCopies]);

  const saveClipLimits = async (next: ClipPrefs) => {
    setClipPrefs(next);
    saveClipPrefs(next);
    try {
      await clipsBackend?.setLimits(next);
      setNotice({ tone: "success", text: "Settings saved" });
    } catch (e) {
      fail(e);
    }
  };

  // The read-only test hook: always the latest state.
  const snapshot = useRef<ShellSnapshot | null>(null);
  snapshot.current = {
    tabs: tabs.tabs,
    active: tabs.active,
    theme,
    aura,
    left: panels.left,
    right: panels.right,
    mode: settings.mode,
    port: settings.port,
    sessions,
    vpn,
    transfers,
    clipboard: frontClips.map(hookRow),
    copies: frontId ? copies.filter((c) => c.sessionId === frontId).map(hookRow) : [],
    rightSidebar: { clipboardCollapsed: collapsed.clipboard, copiesCollapsed: collapsed.copies },
    summaries: frontSummaries.map((x) => ({ id: x.id, source: x.source, savedTo: x.savedTo })),
    inbox: { unsorted },
    shortcuts: frontShortcuts,
    viewer,
    vnc: vncHook,
    savedPorts,
    portConnections: frontId ? (portConns[frontId] ?? []) : [],
    openPort: { open: portDialog === "open-port", scanning: scanning.length ? scanning[scanning.length - 1] : null, scanned },
    savedChats: frontChats,
    builds,
    // threads is read when the hook is called: a key's panel is made in FragSidebarParts' layout effect, after this render.
    ...(frag ? { frag: { threadKey: frag.threadKey, label: frag.label, route: frag.route, get threads() { return frag.keeper.all().map((k) => k.key); } } } : {}),
  };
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

  // T7: open a shortcut: its session's tab (and with it the Clipboard sidebar, D2), then its opener.
  const openShortcut = (sessionId: string, sc: Shortcut) => {
    const s = sessionList.find((x) => x.id === sessionId);
    if (s) openSession(s);
    if (sc.type === "web") {
      if (!isWebUrl(sc.target)) return fail(new Error("Only http:// and https:// shortcuts open in the viewing area."));
      setViews((v) => ({ ...v, [sessionId]: { shortcutId: sc.id, url: sc.target.trim() } }));
      setControl(false);
      setStalled(false);
      return;
    }
    if (sc.type === "vnc") {
      // T8: a target without a port takes the first of Settings → VNC ports, else 5900 (A).
      const t = parseVncTarget(sc.target.trim(), defaultVncPort(remote.vncPorts));
      if (!t) return fail(new Error(`${sc.label} is not a VNC address (host or host:port).`));
      vncOpens.current += 1;
      setViews((v) => ({ ...v, [sessionId]: { kind: "vnc", shortcutId: sc.id, url: formatVncTarget(t), port: t.port, opened: vncOpens.current } }));
      setControl(false);
      setFit(true);
      return;
    }
    if (!opener) return fail(new Error("Shatter's shortcuts are not ready yet. Try again in a moment."));
    opener.openExternal(sessionId, sc).then(
      (text) => text && setNotice({ tone: "success", text }),
      (e: unknown) => fail(e),
    );
  };

  /** Improvement 7: Resume opens the session's primary shortcut and its clipboard; nothing is pasted. */
  const resume = (sessionId: string) => {
    const first = primaryShortcut(shortcutsBy[sessionId] ?? []);
    if (!first) return;
    openShortcut(sessionId, first);
    if (!isPhone()) setPanels((p) => ({ ...p, right: true }));
  };

  const saveShortcuts = async (sessionId: string, list: Shortcut[]): Promise<boolean> => {
    try {
      const r = await backend.saveShortcuts(sessionId, list);
      setShortcutsBy((m) => ({ ...m, [sessionId]: r.list }));
      const changed = r.session;
      if (changed) {
        loadedShortcuts.current.set(sessionId, changed.lastActivity);
        setSessionList((l) => applyEvent(l, { type: "session-changed", session: changed }));
      }
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  /** Improvement 13: the session as Markdown on the clipboard (names and labels only, never clip text). */
  const copyMarkdown = async (sessionId: string) => {
    try {
      const s = sessionList.find((x) => x.id === sessionId);
      if (!s) throw new Error("That session is not there any more.");
      const shortcuts = shortcutsBy[sessionId] ?? (await backend.shortcuts(sessionId));
      const listed = clipsBackend ? await clipsBackend.list(sessionId).catch(() => []) : [];
      const sums = summariesBackend ? sessionSummaries(mergeSummaries(allSummaries, await summariesBackend.list(sessionId).catch(() => [])), sessionId) : [];
      const summaries = await Promise.all(sums.map(async (x) => ({ name: x.name, body: (await summariesBackend?.body(sessionId, x.id).catch(() => "")) ?? "" })));
      await navigator.clipboard.writeText(sessionMarkdown(s, { shortcuts, clips: sessionClips(mergeClips(clips, listed), sessionId), summaries }));
      setNotice({ tone: "success", text: "Copied as Markdown" });
    } catch (e) {
      fail(e);
    }
  };

  const closeView = (sessionId: string) => setViews((v) => Object.fromEntries(Object.entries(v).filter(([id]) => id !== sessionId)));

  // S2: open a file as a Collide tab in `sessionId`: it replaces the session's one view. A file the editor cannot open shows
  // Collide's own cause-and-fix text in the toast, and no view.
  const openCollide = async (sessionId: string, ref: CollideRef | (() => Promise<CollideRef>)) => {
    const b = collideBackend;
    if (!b) return;
    const n = ++collideOpens.current;
    const mod = import("../collide/CollideTab");
    setCollidePending(sessionId);
    try {
      const file = await b.open(typeof ref === "function" ? await ref() : ref);
      const prepared = await (await mod).prepareCollide(file);
      if (n !== collideOpens.current) return;
      setViews((v) => ({ ...v, [sessionId]: { kind: "collide", shortcutId: `collide-${n}`, url: file.file, opened: n, collide: { file, prepared } } }));
      setControl(false);
      setStalled(false);
    } catch (e) {
      if (n !== collideOpens.current) return;
      const text = await mod.then((m) => m.collideErrorText(e)).catch(() => message(e));
      fail(new Error(text));
    } finally {
      if (n === collideOpens.current) setCollidePending(null);
    }
  };
  const collideSaved = (sessionId: string, file: string) =>
    setViews((v) => {
      const e = v[sessionId];
      if (e?.kind !== "collide" || !e.collide) return v;
      const format = fileKind(file) === "markdown" ? "markdown" : "collide";
      return { ...v, [sessionId]: { ...e, url: file, collide: { ...e.collide, file: { ...e.collide.file, file, name: baseName(file), format } } } };
    });
  // S2: a .collide, .png or .md dropped on the viewing area opens the same way (main checks the path on the desktop).
  const dragOver = (e: DragEvent) => {
    if (collideBackend && e.dataTransfer?.types?.includes("Files")) e.preventDefault();
  };
  const drop = (e: DragEvent) => {
    const f = e.dataTransfer?.files?.[0];
    if (!collideBackend || !f) return;
    e.preventDefault();
    if (!frontSession) return fail(new Error("Open a session first, then drop the file on its viewing area."));
    if (!fileKind(f.name)) return fail(new Error(`${f.name} does not open here. Drop a .collide file, a .png snip or a .md file.`));
    const sid = frontSession.id;
    void openCollide(sid, async () => ({ sessionId: sid, file: await collideBackend.dropped(f) }));
  };
  const saveRemote = (next: RemotePrefs) => {
    setRemote(next);
    saveRemotePrefs(next);
    setNotice({ tone: "success", text: "Settings saved" });
  };

  // T9: the session a port opens in: the one in front, else (Settings in front) the last one that was, while its tab
  // is open. The mesh as the window shows it (connected only).
  useEffect(() => {
    if (frontId) setLastSession(frontId);
  }, [frontId]);
  const portSessionId = frontId ?? (lastSession && tabs.tabs.some((t) => t.kind === "session" && t.sessionId === lastSession) ? lastSession : null);
  const meshNodes = useMemo(() => (vpn.state === "connected" ? vpn.nodes : []), [vpn]);

  /** Open node:port in a session (D23): checked against the mesh, kept once per session, shown in its viewing area
   *  (web: T7's web view; vnc: T8's viewer, View only). Resolves with the reason when refused, else null. */
  const openPortIn = async (sessionId: string, node: string, port: number): Promise<string | null> => {
    const s = sessionList.find((x) => x.id === sessionId);
    if (!s) return "That session is not there any more.";
    if (!portsBackend) return "Open port is not ready yet. Try again in a moment.";
    let t: { node: string; port: number };
    try {
      t = await portsBackend.connect(sessionId, node, port, meshNodes, connectionFor(node, port, remote.vncPorts).kind);
    } catch (e) {
      return message(e);
    }
    const c = connectionFor(t.node, t.port, remote.vncPorts);
    setPortConns((m) => {
      const l = m[sessionId] ?? [];
      return l.some((x) => x.node === c.node && x.port === c.port) ? m : { ...m, [sessionId]: [...l, c] };
    });
    openSession(s);
    const id = portShortcutId(c.node, c.port);
    // The same node:port again reuses the view that shows it.
    if (views[sessionId]?.shortcutId !== id) {
      const shortcut = portShortcut(c);
      if (c.kind === "web") setViews((v) => ({ ...v, [sessionId]: { kind: "web", shortcutId: id, url: c.target, shortcut, conn: true } }));
      else {
        vncOpens.current += 1;
        const opened = vncOpens.current;
        setViews((v) => ({ ...v, [sessionId]: { kind: "vnc", shortcutId: id, url: c.target, port: c.port, opened, shortcut, conn: true } }));
        setFit(true);
      }
      setControl(false);
      setStalled(false);
    }
    return null;
  };
  // T10: saved chats. Every change saves the whole list of that session (checked on the host, chatRef included).
  const writeChats = async (sessionId: string, list: SavedChat[]): Promise<string | null> => {
    if (!chatsBackend) return "Saved chats are not ready yet. Try again in a moment.";
    try {
      const saved = await chatsBackend.save(sessionId, list);
      setChatsBy((m) => ({ ...m, [sessionId]: saved }));
      return null;
    } catch (e) {
      return message(e);
    }
  };
  const changeChats = (sessionId: string, change: (l: SavedChat[]) => SavedChat[]) =>
    void writeChats(sessionId, change(chatsBy[sessionId] ?? [])).then((why) => why && setChatNote({ tone: "alert", text: why }));
  const saveChatFromDialog = async (input: ChatInput): Promise<string | null> => {
    if (!frontId) return "Open a session first: a chat is saved in the session in front.";
    const r = checkChatInput(input, { nodes: meshNodes, defaultPort: defaultVncPort(remote.vncPorts) });
    if (!r.ok) return r.error;
    const list = chatsBy[frontId] ?? [];
    // createdAt strictly after every chat in the list, so the newest one is first even within one millisecond.
    const latest = list.reduce((m, c) => Math.max(m, Date.parse(c.createdAt)), 0);
    const chat: SavedChat = { id: newChatId(), label: r.label, kind: r.kind, node: r.node, port: r.port, chatRef: r.chatRef, pinned: false, createdAt: new Date(Math.max(Date.now(), latest + 1)).toISOString() };
    const why = await writeChats(frontId, [...list, chat]);
    if (!why) {
      setChatDialog(false);
      setNotice({ tone: "success", text: `Saved ${chat.label}` });
    }
    return why;
  };
  /** Open a saved chat (D25): its VNC session (T9's vnc PortConnection, View only, reused when that node:port is in
   *  front already), then the helper request, again on every click. Without a helper the desktop shows (R9). */
  const openChat = async (chat: SavedChat) => {
    const sessionId = frontId;
    const s = sessionList.find((x) => x.id === sessionId);
    if (!sessionId || !s) return;
    const ref = parseChatRef(chat.kind, chat.chatRef);
    if (!ref.ok) {
      setChatNote({ tone: "alert", text: `${chat.label} was not opened: its chat reference is refused. ${ref.error}` });
      return;
    }
    if (!portsBackend || !chatsBackend) {
      setChatNote({ tone: "alert", text: "Saved chats are not ready yet. Try again in a moment." });
      return;
    }
    // T10 review: a mesh node only, by its mesh name or address (this PC too); never loopback.
    if (isLoopbackNode(chat.node)) {
      setChatNote({ tone: "alert", text: `${chat.label} was not opened: ${chat.node} is not a node of your tailnet.` });
      return;
    }
    let view: ViewEntry;
    try {
      const t = await portsBackend.connect(sessionId, chat.node, chat.port, meshNodes, "vnc");
      const c: PortConnection = { node: t.node, port: t.port, kind: "vnc", target: `${t.node}:${t.port}` };
      setPortConns((m) => {
        const l = m[sessionId] ?? [];
        return l.some((x) => x.node === c.node && x.port === c.port) ? m : { ...m, [sessionId]: [...l, c] };
      });
      view = { kind: "vnc", shortcutId: portShortcutId(c.node, c.port), url: c.target, port: c.port, shortcut: portShortcut(c), conn: true };
    } catch (e) {
      setChatNote({ tone: "alert", text: message(e) });
      return;
    }
    openSession(s);
    const shown = views[sessionId];
    if (!(shown?.kind === "vnc" && shown.url === view.url)) {
      vncOpens.current += 1;
      setViews((v) => ({ ...v, [sessionId]: { ...view, opened: vncOpens.current } }));
      setFit(true);
      setControl(false);
      setStalled(false);
    }
    setChatNote({ tone: "status", text: `Opening ${view.url}…` });
    const r = await chatsBackend.showChat(sessionId, chat).catch((e: unknown) => ({ ok: false as const, mode: "desktop" as const, reason: "helper-error" as const, error: message(e) }));
    if (r.ok) setChatNote({ tone: "status", text: `Asked the Shatter helper on ${chat.node} to bring ${chat.label} to the front.` });
    else setChatNote({ tone: r.reason === "invalid-chat-ref" ? "alert" : "status", text: r.error });
  };
  const cliOpen = useRef<(e: { sessionId: string; node: string; port: number }) => Promise<unknown>>(async () => undefined);
  cliOpen.current = async (e) => {
    const why = await openPortIn(e.sessionId, e.node, e.port);
    if (why) fail(new Error(why));
    else setNotice({ tone: "success", text: `shatter open-port: opened ${e.node}:${e.port}` });
  };
  const openPortFromDialog = async (node: string, port: number): Promise<string | null> => {
    if (!portSessionId) return "Open a session first: a port opens in the session in front.";
    const why = await openPortIn(portSessionId, node, port);
    if (!why) setPortDialog(null);
    return why;
  };
  const savePort = (node: string, port: number) => {
    const next = addSavedPort(savedPorts, node, port);
    setSavedPorts(next);
    saveSavedPorts(next);
    setNotice({ tone: "success", text: `Saved ${node}:${port}` });
  };
  const scanNode = (node: string) => {
    if (!portsBackend) return;
    setScanning((l) => [...l.filter((x) => x !== node), node]);
    portsBackend
      .scan(node, meshNodes)
      .then(
        (r) =>
          setScanned((l) => {
            const e = { node: r.node, ports: [...r.open] };
            return l.some((x) => x.node === r.node) ? l.map((x) => (x.node === r.node ? e : x)) : [...l, e];
          }),
        fail,
      )
      .finally(() => setScanning((l) => l.filter((x) => x !== node)));
  };
  const pickVncNode = (node: string) => {
    setPortDialog(null);
    if (!portSessionId) return;
    void openPortIn(portSessionId, node, defaultVncPort(remote.vncPorts)).then((why) => why && fail(new Error(why)));
  };
  // A port dialog may open a VNC view: load noVNC now, so the view connects as soon as it shows.
  useEffect(() => {
    if (portDialog) void import("@novnc/novnc").catch(() => undefined);
  }, [portDialog]);
  const closePortDialog = () => {
    setPortDialog(null);
    if (isPhone()) setPanels((p) => ({ ...p, left: false }));
  };

  // S13: Open a running build: T7's web view (View only) of http://localhost:<port><path> in the session in front;
  // with no session in front (empty area or Settings), in the session "Project Iron demos", created once and reused.
  const onBuildsStatus = useCallback((st: BuildsStatus) => {
    setBuilds({ online: st.online, apps: st.apps.map((a) => ({ name: a.name, status: a.status, running: a.running, web: a.web })) });
    setBuildRows((prev) => {
      const next = st.apps.map((a) => ({ name: a.name, port: a.port }));
      return prev.length === next.length && prev.every((r, i) => r.name === next[i].name && r.port === next[i].port) ? prev : next;
    });
  }, []);
  const openBuild = async (app: BuildApp) => {
    const url = buildUrl(app);
    if (!isWebUrl(url)) return fail(new Error(`${app.name} has no web address Shatter can show.`));
    let s: Session | null = frontSession;
    if (!s) {
      s = sessionList.find((x) => x.name === DEMOS_SESSION) ?? null;
      if (!s) {
        try {
          // Two quick clicks share one create.
          demosPending.current ??= backend.create({ name: DEMOS_SESSION });
          const created = await demosPending.current;
          setSessionList((l) => applyEvent(l, { type: "session-created", session: created }));
          s = created;
        } catch (e) {
          return fail(e);
        } finally {
          demosPending.current = null;
        }
      }
      openSession(s);
    }
    const sessionId = s.id;
    const shortcut: Shortcut = { id: `build-${app.name}`, label: app.name, type: "web", target: url, opensIn: "viewing-area" };
    setViews((v) => ({ ...v, [sessionId]: { kind: "web", shortcutId: shortcut.id, url, shortcut, conn: true } }));
    setControl(false);
    setStalled(false);
  };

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
            resumable={resumable}
            onResume={resume}
            onCopyMarkdown={(id) => void copyMarkdown(id)}
            onOpenPort={portSessionId ? () => setPortDialog("open-port") : undefined}
            onNewVnc={portSessionId ? () => setPortDialog("new-vnc") : undefined}
            chats={
              <SavedChatsRegion
                chats={frontChats}
                onSave={frontId ? () => setChatDialog(true) : undefined}
                onOpen={(c) => void openChat(c)}
                onRename={(c, label) => frontId && changeChats(frontId, (l) => l.map((x) => (x.id === c.id ? { ...x, label } : x)))}
                onPin={(c, pinned) => frontId && changeChats(frontId, (l) => l.map((x) => (x.id === c.id ? { ...x, pinned } : x)))}
                onDelete={(c) => frontId && changeChats(frontId, (l) => l.filter((x) => x.id !== c.id))}
                note={chatNote}
              />
            }
            builds={<BuildsPanel backend={buildsBackend} onOpen={(a) => void openBuild(a)} onStatus={onBuildsStatus} />}
          />
        )}
        <main className={`view${front?.kind !== "settings" && frontSession && (frontView || frontCollide) ? " hasweb" : ""}`} data-testid="viewing-area" onDragOver={dragOver} onDrop={drop}>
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
              fragSettings={fragSettings}
              onSaveFrag={(v) => void saveFrag(v)}
              clipPrefs={clipPrefs}
              onSaveClipPrefs={(l) => void saveClipLimits(l)}
              handoff={handoff}
              onSaveHandoff={saveHandoff}
              remote={remote}
              onSaveRemote={saveRemote}
              savedPorts={savedPorts}
              onSaveSavedPorts={(p) => {
                setSavedPorts(p);
                saveSavedPorts(p);
                setNotice({ tone: "success", text: "Settings saved" });
              }}
            />
          ) : frontSession ? (
            <>
              {frontCollide && collideBackend && collidePending !== frontSession.id && (
                <Suspense fallback={null}>
                  <CollideTab
                    key={`${frontSession.id}:${frontCollideEntry?.opened ?? 0}`}
                    sessionId={frontSession.id}
                    file={frontCollide.file}
                    prepared={frontCollide.prepared}
                    backend={collideBackend}
                    liveRef={collideLive}
                    themeKey={`${theme}:${aura}`}
                    onSaved={(file) => collideSaved(frontSession.id, file)}
                    onError={fail}
                    onNotice={(text) => setNotice({ tone: "success", text })}
                    onClose={() => closeView(frontSession.id)}
                  />
                </Suspense>
              )}
              {frontVnc && (
                <VncView
                  key={vncKey}
                  sessionId={frontSession.id}
                  shortcut={frontVnc.shortcut}
                  target={frontVnc.url}
                  port={frontVnc.port ?? defaultVncPort(remote.vncPorts)}
                  ultravncSettings={remote.ultravncSettings}
                  backend={vncBackend}
                  mode={control ? "control" : "view-only"}
                  fit={fit}
                  controlRule={remote.controlRule}
                  stale={stale}
                  onMode={(m) => setControl(m === "control" && !stale)}
                  onFit={setFit}
                  onStatus={(patch) => setVncStatus((st) => ({ ...st, ...patch }))}
                  onDisconnect={() => closeView(frontSession.id)}
                  onClose={() => closeView(frontSession.id)}
                  onError={(text) => setNotice({ tone: "error", text })}
                />
              )}
              {frontView && !frontVnc && (
                <ViewingArea
                  shortcut={frontView.shortcut}
                  url={frontView.url}
                  mode={control ? "control" : "view-only"}
                  embed={opener?.embed ?? "none"}
                  stale={stale}
                  staleSince={staleSince}
                  onMode={(m) => setControl(m === "control" && !stale)}
                  onClose={() => closeView(frontSession.id)}
                  onStalled={setStalled}
                  onGuestInput={opener?.setInput}
                  frame={frontFrame}
                  onFrame={chooseFrame}
                  onBlocked={() => {
                    const sc = frontView.shortcut;
                    closeView(frontSession.id);
                    // T9: a PortConnection has no saved shortcut for a window of its own.
                    if (frontView.conn) return fail(new Error(`${sc.label} does not allow embedding: open it in a browser.`));
                    opener?.openWindow(frontSession.id, sc).then(
                      () => setNotice({ tone: "success", text: `${sc.label} does not allow embedding: opened in its own window` }),
                      (e: unknown) => fail(e),
                    );
                  }}
                />
              )}
              <SessionArea session={frontSession} onExport={() => void exportSession(frontSession.id)}>
                <ShortcutsPanel
                  key={`sc-${frontSession.id}`}
                  shortcuts={frontShortcuts}
                  health={(x) => (vpn.state === "connected" ? shortcutHealth(x, vpn.nodes) : "unknown")}
                  showing={frontView?.shortcutId ?? null}
                  onOpen={(x) => openShortcut(frontSession.id, x)}
                  onSave={(list) => saveShortcuts(frontSession.id, list)}
                />
                <SummaryPanel
                  key={frontSession.id}
                  request={handoff.summaryRequest || DRAFT_SUMMARY_REQUEST}
                  draft={!handoff.summaryRequest}
                  captured={captured}
                  summaries={frontSummaries}
                  onCopy={copyText}
                  onSave={saveSummary}
                  onView={viewSummary}
                />
              </SessionArea>
            </>
          ) : (
            <EmptyArea />
          )}
        </main>
        {panels.right && (
          <RightSidebar
            hasSession={!!frontSession}
            clips={frontClips}
            copies={frontId ? copies.filter((c) => c.sessionId === frontId) : []}
            clipboardCollapsed={collapsed.clipboard}
            copiesCollapsed={collapsed.copies}
            onToggleClipboard={() => setCollapsed((c) => ({ ...c, clipboard: !c.clipboard }))}
            onToggleCopies={() => setCollapsed((c) => ({ ...c, copies: !c.copies }))}
            onCopy={(c) => void clipAction(async () => writeText(await cb().clipText(c)))}
            onUnpin={unpin}
            onOpen={(c) => void clipAction(() => cb().open(c))}
            onOpenCollide={collideBackend && frontSession ? (c) => void openCollide(frontSession.id, { sessionId: c.sessionId, clipId: c.id }) : undefined}
            onPin={pin}
            onCopyLocal={(c) => void writeText(c.text)}
            pullOpen={pullOpen}
            onTogglePull={() => setPullFor((p) => (p === frontId ? null : frontId))}
            peers={peers}
            peersLoading={peersLoading}
            onPull={pull}
            fragParts={
              frag
                ? (inner) => (
                    <FragSidebarParts host={frag.host} ask={frag.ask} aiOff={frag.aiOff} sessionId={frontId} threadKey={frag.threadKey} paused={frag.paused} onTogglePaused={frag.togglePaused} onPin={frag.pin} keeper={frag.keeper}>
                      {inner}
                    </FragSidebarParts>
                  )
                : undefined
            }
          />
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
      {portDialog === "open-port" && (
        <OpenPortDialog nodes={meshNodes} saved={savedPorts} scanned={scanned} scanning={scanning} vncPorts={remote.vncPorts} onScan={scanNode} onOpen={openPortFromDialog} onSavePort={savePort} onClose={closePortDialog} />
      )}
      {portDialog === "new-vnc" && <NewVncDialog nodes={meshNodes} port={defaultVncPort(remote.vncPorts)} onPick={pickVncNode} onClose={closePortDialog} />}
      {chatDialog && (
        <SaveChatDialog
          defaultPort={defaultVncPort(remote.vncPorts)}
          onSave={saveChatFromDialog}
          onClose={() => {
            setChatDialog(false);
            if (isPhone()) setPanels((p) => ({ ...p, left: false }));
          }}
        />
      )}
      <Toasts notice={notice} />
    </div>
  );
}
