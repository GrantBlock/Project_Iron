import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getClient, onClientChange } from "./client";
import { version } from "../package.json";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { MobileComposer } from "./components/MobileComposer";
import { MobileHeader } from "./components/MobileHeader";
import { TabBar } from "./components/TabBar";
import { checkConnection, dismissForbidden, endPairedPause, loadSession, PAIRED_PAUSE_MS, session } from "./pairing/session";
import { HomeScreen } from "./screens/HomeScreen";
import { PairScreen } from "./screens/PairScreen";
import { FragScreen, PortsScreen } from "./screens/PlaceholderScreens";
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
    if (push) window.history.pushState({ hoard: path }, "", path);
    else if (path !== window.location.pathname) window.history.replaceState(null, "", path);
    setRoute(next);
  }, []);
  return [route, navigate] as const;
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
    },
    checkAndPaint,
  );

  const goTab = useCallback((tab: Tab) => navigate({ tab, settings: false }), [navigate]);
  const openSettings = () => navigate({ tab: route.tab, settings: true }, true);
  // Back to where Settings was opened from; a deep link to /hoard/settings has nothing to go back to, so go Home.
  const closeSettings = () => (window.history.state?.hoard ? window.history.back() : goTab(route.tab));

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
        ) : route.tab === "home" ? (
          <HomeScreen go={goTab} />
        ) : route.tab === "jolt" ? (
          <JoltScreen />
        ) : route.tab === "frag" ? (
          <FragScreen />
        ) : (
          <PortsScreen />
        )}
      </main>
      {route.tab === "home" && !route.settings ? <MobileComposer /> : null}
      <TabBar active={route.settings ? null : route.tab} onSelect={goTab} />
    </div>
  );
}
