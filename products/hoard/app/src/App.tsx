import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PortOpened, type MobilePort } from "@hoard/netting-api";
import { clientOrigin, getClient, onClientChange } from "./client";
import { checkProxyUrl } from "./ports/framing";
import { version } from "../package.json";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { MobileComposer } from "./components/MobileComposer";
import { MobileHeader } from "./components/MobileHeader";
import { TabBar } from "./components/TabBar";
import { checkConnection, dismissForbidden, endPairedPause, loadSession, PAIRED_PAUSE_MS, session } from "./pairing/session";
import { homeStore, markStale, refreshNodes, refreshRecent, startHome } from "./home/store";
import { ComputerScreen } from "./screens/ComputerScreen";
import { DistillScreen, type DistillStatus } from "./screens/DistillScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { PairScreen } from "./screens/PairScreen";
import { FragScreen } from "./screens/FragScreen";
import { fragStore, hostBack, send as fragSend, sessionTitle, setMode, setRecording, startFrag, targetSession } from "./frag/store";
import { portsStore, startPorts } from "./ports/store";
import { PortScreen, type PortViewStatus } from "./screens/PortScreen";
import { PortsScreen, type PortsNotice } from "./screens/PortsScreen";
import { JoltScreen } from "./screens/jolt/JoltScreen";
import { jolt, joltHookState, resetJolt } from "./jolt/store";
import { SettingsScreen } from "./screens/SettingsScreen";
import { TalkScreen } from "./screens/TalkScreen";
import { endTalk, talkHookState, useTalk } from "./talk/store";
import { useHoardHook } from "./shell/hook";
import { parseRoute, routePath, type Route } from "./shell/route";
import type { Tab } from "./shell/tabs";
import { useTheme } from "./shell/useTheme";
import "./design/tokens.css";
import "./app.css";

/** Re-check at most every 10 s while the page is visible (contract: <= 15 s), and on `online` / `visibilitychange`. */
const RECHECK_MS = 10_000;

/** The outbox's pending and rejected counts, kept current (H2); follows the client when pairing replaces it. */
function useOutboxCounts() {
  const [counts, setCounts] = useState({ pending: 0, rejected: 0 });
  const [gen, setGen] = useState(0);
  useEffect(() => onClientChange(() => setGen((g) => g + 1)), []);
  useEffect(() => {
    const outbox = getClient().outbox;
    let live = true;
    const update = () => live && setCounts({ pending: outbox.pendingCount, rejected: outbox.rejectedCount });
    const off = outbox.onChange(update);
    outbox.ready.then(update, () => undefined);
    return () => {
      live = false;
      off();
    };
  }, [gen]);
  return counts;
}

/** Marks history entries this page load pushed: `history.state` survives a reload, so an entry from before it (or
 *  from another site) must not be taken for one of ours (review r1). */
const PAGE_LOAD = Math.random().toString(36).slice(2);
/** Back goes to the previous entry only when this page load pushed the current one. */
const canGoBack = () => window.history.state?.hoardLoad === PAGE_LOAD;

function useRoute() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  /** Tab switches replace the entry (tabs are not history); opening Settings pushes one, so Back closes it. */
  const navigate = useCallback((next: Route, push = false) => {
    const path = routePath(next);
    if (push) window.history.pushState({ hoard: path, hoardLoad: PAGE_LOAD }, "", path);
    else if (path !== window.location.pathname) window.history.replaceState(null, "", path);
    setRoute(next);
  }, []);
  return [route, navigate] as const;
}

/** The browser's own network flag (false = no network at all). */
function useBrowserOnline() {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/** Keeps the connection fresh while paired: a timer while visible, and the browser's online / visibility events. */
function useConnectionWatch(paired: boolean) {
  useEffect(() => {
    if (!paired) return;
    const visible = () => document.visibilityState !== "hidden";
    const check = () => {
      if (visible()) void checkConnection();
    };
    const timer = window.setInterval(check, RECHECK_MS);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [paired]);
}

/** H7: the mobile ports list, kept for the current client while paired (live on every tab). */
function usePorts(paired: boolean) {
  const [gen, setGen] = useState(0);
  useEffect(() => onClientChange(() => setGen((g) => g + 1)), []);
  useEffect(() => (paired ? startPorts(getClient()) : undefined), [paired, gen]);
  return useSyncExternalStore(portsStore.subscribe, portsStore.get);
}

const PORT_NOTICE_TEXT: Record<NonNullable<PortsNotice> | "none", string | null> = {
  none: null,
  offline: "You're offline. Connect to Netting to open a port.",
  "open-failed": "Netting couldn't open that port. Try again.",
  "unsafe-url": "Netting answered with an address that isn't this port's own, so Hoard won't open it.",
};

type PortView = { id: string; label: string; proxyUrl: string | null; status: PortViewStatus };
const isOnline = (c: string) => c === "online" || c === "relayed";
const inPortEntry = () => Boolean((window.history.state as { hoardPort?: string } | null)?.hoardPort);

/** H7 S4a: open a port (POST /ports/{id}/open, once, never offline) and show it full screen. The view has its own
 *  history entry, so the phone's Back closes it like the back bar does. */
function usePortView(connection: string, paired: boolean) {
  const [view, setView] = useState<PortView | null>(null);
  const [notice, setNotice] = useState<PortsNotice>(null);
  const seq = useRef(0);
  const drop = useCallback(() => {
    seq.current += 1;
    setView(null);
  }, []);
  const close = useCallback(() => {
    if (inPortEntry()) window.history.back();
    else drop();
  }, [drop]);
  useEffect(() => {
    const onPop = () => {
      if (!inPortEntry()) drop();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [drop]);
  useEffect(() => {
    if (!paired) drop();
  }, [paired, drop]);
  useEffect(() => {
    if (isOnline(connection)) setNotice((n) => (n === "offline" ? null : n));
  }, [connection]);

  const open = useCallback(
    async (port: MobilePort) => {
      if (!isOnline(connection)) {
        setNotice("offline");
        return;
      }
      setNotice(null);
      const mine = ++seq.current;
      setView({ id: port.id, label: port.label, proxyUrl: null, status: "loading" });
      window.history.pushState({ hoardPort: port.id }, "", window.location.pathname);
      let proxyUrl: string | null;
      try {
        const r = await getClient().request({ method: "POST", path: `/ports/${encodeURIComponent(port.id)}/open`, schema: PortOpened, retries: 0 });
        // Review r1: only the port's own subdomain of the paired server, never Hoard's origin or another host.
        proxyUrl = checkProxyUrl(r.proxyUrl, port.id, clientOrigin(), window.location.origin);
      } catch {
        if (mine !== seq.current) return;
        close();
        setNotice("open-failed");
        return;
      }
      if (mine !== seq.current) return;
      if (!proxyUrl) {
        close();
        setNotice("unsafe-url");
        return;
      }
      const url = proxyUrl;
      setView((v) => (v && v.id === port.id ? { ...v, proxyUrl: url } : v));
    },
    [connection, close],
  );
  const onStatus = useCallback((status: PortViewStatus) => setView((v) => (v && v.status !== status ? { ...v, status } : v)), []);
  return { view, notice, setNotice, open, close, onStatus };
}

const inTalkEntry = () => Boolean((window.history.state as { hoardTalk?: boolean } | null)?.hoardTalk);
/** End leaves the Talk through history entry, if it is the current one. */
const leaveTalkEntry = () => {
  if (inTalkEntry()) window.history.back();
};

/** H12: the Talk through screen has its own history entry (same path), so the phone's Back ends it like End does. */
function useTalkHistory(open: boolean) {
  useEffect(() => {
    if (!open) return;
    if (!inTalkEntry()) window.history.pushState({ ...(window.history.state ?? {}), hoardTalk: true }, "", window.location.pathname);
    const onPop = () => {
      if (!inTalkEntry()) endTalk();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);
}

const hostOf = (origin: string) => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

/** The test hook's check: resolves once the check ran and React has painted the result. */
const checkAndPaint = async () => {
  await checkConnection();
  await new Promise((r) => setTimeout(r, 30));
};

export default function App() {
  const [route, navigate] = useRoute();
  const { theme, choice, setChoice } = useTheme();
  const s = useSyncExternalStore(session.subscribe, session.get);
  const outbox = useOutboxCounts();
  const ports = usePorts(s.paired);
  const portView = usePortView(s.connection, s.paired);
  const { setNotice } = portView;
  useEffect(() => setNotice(null), [route.tab, setNotice]);
  const [distillStatus, setDistillStatus] = useState<DistillStatus>("loading");
  /** H13: the joint history length right after the Distill entry was pushed (the frame's own navigations add to it). */
  const distillLen = useRef<number | null>(null);
  useSyncExternalStore(jolt.subscribe, jolt.get); // re-render so __hoard.state().jolt stays current
  const talk = useTalk();
  useTalkHistory(talk !== null);
  useEffect(() => {
    if (!s.paired) endTalk();
  }, [s.paired]);

  useEffect(() => {
    void loadSession();
  }, []);
  useConnectionWatch(s.paired);
  const browserOnline = useBrowserOnline();
  const home = useSyncExternalStore(homeStore.subscribe, homeStore.get);
  // H4: Home's data loads and listens while paired (a new pairing or a wipe starts it over).
  useEffect(() => (s.paired ? startHome() : undefined), [s.paired]);
  // H6: Frag sessions load and listen while paired.
  useEffect(() => (s.paired ? startFrag() : undefined), [s.paired]);
  const frag = useSyncExternalStore(fragStore.subscribe, fragStore.get);
  const offline = !browserOnline || s.connection === "server-down" || s.connection === "no-tailnet";
  const reachable = browserOnline && (s.connection === "online" || s.connection === "relayed");
  useEffect(() => {
    if (!s.paired) return;
    // H11: while no host is reachable the outbox waits (no requests into a host known to be down); it starts
    // again, and sends what waited once, when Netting answers.
    if (offline) {
      markStale();
      getClient().outbox.stop();
    } else if (reachable) {
      getClient().outbox.start();
      // Netting answers (again): confirm what is shown.
      void refreshNodes();
      void refreshRecent();
      getClient().outbox.wake(); // queued saves and notes go now, not after the backoff sleep (H8)
      hostBack();
    }
  }, [s.paired, offline, reachable]);
  const nodeCached = offline || !home.live;
  useEffect(() => {
    if (!s.justPaired) return;
    const t = window.setTimeout(endPairedPause, PAIRED_PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [s.justPaired]);
  // Forget or revoke: the next pairing starts on Home, not on the screen the phone was on.
  const wasPaired = useRef(false);
  useEffect(() => {
    if (wasPaired.current && !s.paired) {
      resetJolt();
      navigate({ tab: "home", settings: false });
    }
    wasPaired.current = s.paired;
  }, [s.paired, navigate]);

  // AI rule (PLAN fold-in): with no host reachable Ask is removed and the composer is on Note.
  // Until the first check has answered (connection "unknown") no host is known to be reachable either (review r1).
  const askAvailable = reachable;
  const fragMode = askAvailable ? frag.mode : "note";
  const fragTarget = targetSession(frag);

  useHoardHook(
    {
      version,
      route: routePath(route),
      tab: route.tab,
      theme,
      connection: s.connection,
      outbox,
      paired: s.paired,
      deviceName: s.deviceName,
      jolt: joltHookState(),
      nodes: (home.nodes ?? []).map((n) => ({ id: n.id, online: nodeCached ? false : n.online, path: n.path })),
      frag: { sessionId: fragTarget, mode: fragMode, streaming: Object.keys(frag.streams).length > 0, recording: frag.recording },
      ports: ports.ports.map((p) => ({ id: p.id, status: p.status })),
      portView: portView.view ? { id: portView.view.id, status: portView.view.status } : null,
      talk: talkHookState(talk),
      distill: route.distill ? { status: distillStatus } : null,
    },
    checkAndPaint,
  );

  const goTab = useCallback((tab: Tab) => navigate({ tab, settings: false }), [navigate]);
  const openComputer = (id: string) => navigate({ tab: "home", settings: false, computer: id }, true);
  // Back to Home; a deep link or a reload on /hoard/computers/<id> has nothing of ours to go back to, so replace it.
  const closeComputer = () => (canGoBack() ? window.history.back() : goTab("home"));
  const openDistill = () => {
    setDistillStatus("loading");
    navigate({ tab: "home", settings: false, distill: true }, true);
    distillLen.current = window.history.length;
  };
  // Back to Home. Only when the Distill entry is ours and the frame added none of its own does Back go back in
  // history; otherwise (deep link, reload, Distill navigated inside the frame) Home replaces the entry (A).
  const closeDistill = () => {
    const ours = canGoBack() && distillLen.current === window.history.length;
    distillLen.current = null;
    if (ours) window.history.back();
    else goTab("home");
  };
  const openSession = useCallback((id: string) => navigate({ tab: "frag", settings: false, session: id }, true), [navigate]);
  // Back to the list; a deep link or a reload on a thread has nothing of ours to go back to, so replace it.
  const closeSession = useCallback(() => (canGoBack() ? window.history.back() : navigate({ tab: "frag", settings: false })), [navigate]);
  const openSettings = () => navigate({ tab: route.tab, settings: true }, true);
  // Back to where Settings was opened from; a deep link to /hoard/settings has nothing to go back to, so go Home.
  const closeSettings = () => (canGoBack() ? window.history.back() : goTab(route.tab));

  if (!s.loaded) return <div className="shell" data-theme={theme} />;

  if (!s.paired || s.justPaired) {
    return (
      <div className="shell" data-theme={theme}>
        <PairScreen connection={s.connection} revokedNotice={s.revokedNotice} server={hostOf(window.location.origin)} />
      </div>
    );
  }

  // H12 Talk through is full screen; the route under it is kept, so End shows the Frag thread or preview again.
  if (talk) {
    return (
      <div className="shell" data-theme={theme}>
        <TalkScreen d={talk} onEnd={leaveTalkEntry} />
      </div>
    );
  }

  // H13: Distill is full screen over Home: no header, banner or tab bar; the tab stays Home.
  if (route.distill) {
    return (
      <div className="shell shell--full" data-theme={theme}>
        <DistillScreen online={s.connection === "unknown" ? null : reachable} onBack={closeDistill} onStatus={setDistillStatus} />
      </div>
    );
  }

  // S4a is full screen: no header, banner or tab bar; the tab stays Ports.
  if (portView.view) {
    return (
      <div className="shell" data-theme={theme}>
        <PortScreen
          key={portView.view.id}
          label={portView.view.label}
          proxyUrl={portView.view.proxyUrl}
          onBack={portView.close}
          onStatus={portView.onStatus}
        />
      </div>
    );
  }

  return (
    <div className="shell" data-theme={theme}>
      <MobileHeader connection={s.connection} onSettings={openSettings} />
      <ConnectionBanner connection={s.connection} lastOkAt={s.lastOkAt} />
      {s.forbiddenNotice ? (
        <div className="forbidden-notice" data-testid="forbidden-notice" role="status">
          <span>This phone isn't allowed to do that. Check its scopes on the Netting dashboard.</span>
          <button type="button" onClick={dismissForbidden}>
            Dismiss
          </button>
        </div>
      ) : null}
      <main className="shell__main">
        {route.settings ? (
          <SettingsScreen
            onBack={closeSettings}
            server={hostOf(s.origin ?? window.location.origin)}
            deviceName={s.deviceName}
            themeChoice={choice}
            setTheme={setChoice}
          />
        ) : route.computer ? (
          <ComputerScreen
            id={route.computer}
            offline={offline}
            onBack={closeComputer}
            ports={ports.ports.filter((p) => p.nodeId === route.computer)}
            portsStale={ports.fromCache}
            portNotice={PORT_NOTICE_TEXT[portView.notice ?? "none"]}
            onOpenPort={portView.open}
          />
        ) : route.tab === "home" ? (
          <HomeScreen go={goTab} openComputer={openComputer} openDistill={openDistill} offline={offline} health={s.health} />
        ) : route.tab === "jolt" ? (
          <JoltScreen />
        ) : route.tab === "frag" ? (
          <FragScreen sessionId={route.session} open={openSession} back={closeSession} offline={offline} deviceName={s.deviceName} />
        ) : (
          <PortsScreen ports={ports.ports} nodeNames={ports.nodeNames} loaded={ports.loaded} stale={ports.fromCache} asOf={ports.asOf} notice={portView.notice} onOpen={portView.open} />
        )}
      </main>
      {!route.settings && !route.computer && (route.tab === "home" || (route.tab === "frag" && route.session)) ? (
        <MobileComposer
          context={sessionTitle(route.tab === "frag" ? (route.session ?? null) : fragTarget, frag)}
          mode={fragMode}
          askAvailable={askAvailable}
          onMode={setMode}
          disabled={route.tab === "home" && !fragTarget}
          onRecording={setRecording}
          onSend={(text, files, mode, audio) => {
            const target = route.tab === "frag" && route.session ? route.session : fragTarget;
            if (!target) return;
            void fragSend(target, mode, text, files, audio);
            if (route.tab === "home") navigate({ tab: "frag", settings: false, session: target });
          }}
        />
      ) : null}
      <TabBar active={route.settings ? null : route.tab} onSelect={goTab} />
    </div>
  );
}
