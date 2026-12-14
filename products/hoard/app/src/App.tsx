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
import { HomeScreen } from "./screens/HomeScreen";
import { PairScreen } from "./screens/PairScreen";
import { portsStore, startPorts } from "./ports/store";
import { FragScreen, JoltScreen } from "./screens/PlaceholderScreens";
import { PortScreen, type PortViewStatus } from "./screens/PortScreen";
import { PortsScreen, type PortsNotice } from "./screens/PortsScreen";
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

/** H7: the mobile ports list, kept for the current client while paired (live on every tab). */
function usePorts(paired: boolean) {
  const [gen, setGen] = useState(0);
  useEffect(() => onClientChange(() => setGen((g) => g + 1)), []);
  useEffect(() => (paired ? startPorts(getClient()) : undefined), [paired, gen]);
  return useSyncExternalStore(portsStore.subscribe, portsStore.get);
}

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
    if (wasPaired.current && !s.paired) navigate({ tab: "home", settings: false });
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
      ports: ports.ports.map((p) => ({ id: p.id, status: p.status })),
      portView: portView.view ? { id: portView.view.id, status: portView.view.status } : null,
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
        ) : route.tab === "home" ? (
          <HomeScreen go={goTab} />
        ) : route.tab === "jolt" ? (
          <JoltScreen />
        ) : route.tab === "frag" ? (
          <FragScreen />
        ) : (
          <PortsScreen ports={ports.ports} nodeNames={ports.nodeNames} loaded={ports.loaded} stale={ports.fromCache} asOf={ports.asOf} notice={portView.notice} onOpen={portView.open} />
        )}
      </main>
      {route.tab === "home" && !route.settings ? <MobileComposer /> : null}
      <TabBar active={route.settings ? null : route.tab} onSelect={goTab} />
    </div>
  );
}
