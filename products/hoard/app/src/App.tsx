import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getClient, onClientChange } from "./client";
import { version } from "../package.json";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { MobileComposer } from "./components/MobileComposer";
import { MobileHeader } from "./components/MobileHeader";
import { TabBar } from "./components/TabBar";
import { checkConnection, dismissForbidden, endPairedPause, loadSession, PAIRED_PAUSE_MS, session } from "./pairing/session";
import { homeStore, markStale, refreshNodes, refreshRecent, startHome } from "./home/store";
import { ComputerScreen } from "./screens/ComputerScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { PairScreen } from "./screens/PairScreen";
import { FragScreen } from "./screens/FragScreen";
import { PortsScreen } from "./screens/PlaceholderScreens";
import { fragStore, hostBack, send as fragSend, sessionTitle, setMode, startFrag, targetSession } from "./frag/store";
import { JoltScreen } from "./screens/jolt/JoltScreen";
import { jolt, joltHookState, resetJolt } from "./jolt/store";
import { SettingsScreen } from "./screens/SettingsScreen";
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
  useSyncExternalStore(jolt.subscribe, jolt.get); // re-render so __hoard.state().jolt stays current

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
    if (offline) markStale();
    else if (reachable) {
      // Netting answers (again): confirm what is shown.
      void refreshNodes();
      void refreshRecent();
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
      frag: { sessionId: fragTarget, mode: fragMode, streaming: Object.keys(frag.streams).length > 0 },
    },
    checkAndPaint,
  );

  const goTab = useCallback((tab: Tab) => navigate({ tab, settings: false }), [navigate]);
  const openComputer = (id: string) => navigate({ tab: "home", settings: false, computer: id }, true);
  // Back to Home; a deep link or a reload on /hoard/computers/<id> has nothing of ours to go back to, so replace it.
  const closeComputer = () => (canGoBack() ? window.history.back() : goTab("home"));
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
          <ComputerScreen id={route.computer} offline={offline} onBack={closeComputer} />
        ) : route.tab === "home" ? (
          <HomeScreen go={goTab} openComputer={openComputer} offline={offline} health={s.health} />
        ) : route.tab === "jolt" ? (
          <JoltScreen />
        ) : route.tab === "frag" ? (
          <FragScreen sessionId={route.session} open={openSession} back={closeSession} offline={offline} deviceName={s.deviceName} />
        ) : (
          <PortsScreen />
        )}
      </main>
      {!route.settings && !route.computer && (route.tab === "home" || (route.tab === "frag" && route.session)) ? (
        <MobileComposer
          context={sessionTitle(route.tab === "frag" ? (route.session ?? null) : fragTarget, frag)}
          mode={fragMode}
          askAvailable={askAvailable}
          onMode={setMode}
          disabled={route.tab === "home" && !fragTarget}
          onSend={(text, files, mode) => {
            const target = route.tab === "frag" && route.session ? route.session : fragTarget;
            if (!target) return;
            void fragSend(target, mode, text, files);
            if (route.tab === "home") navigate({ tab: "frag", settings: false, session: target });
          }}
        />
      ) : null}
      <TabBar active={route.settings ? null : route.tab} onSelect={goTab} />
    </div>
  );
}
