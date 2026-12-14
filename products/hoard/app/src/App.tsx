import { useCallback, useEffect, useState } from "react";
import { getClient } from "./client";
import { version } from "../package.json";
import { MobileComposer } from "./components/MobileComposer";
import { MobileHeader } from "./components/MobileHeader";
import { TabBar } from "./components/TabBar";
import { HomeScreen } from "./screens/HomeScreen";
import { FragScreen, JoltScreen, PortsScreen, SettingsScreen } from "./screens/PlaceholderScreens";
import { useHoardHook, type Connection } from "./shell/hook";
import { parseRoute, routePath, type Route } from "./shell/route";
import type { Tab } from "./shell/tabs";
import { useTheme } from "./shell/useTheme";
import "./design/tokens.css";
import "./app.css";

/** The outbox's pending and rejected counts, kept current (H2). */
function useOutboxCounts() {
  const [counts, setCounts] = useState({ pending: 0, rejected: 0 });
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
  }, []);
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

export default function App() {
  const [route, navigate] = useRoute();
  const theme = useTheme();
  const connection: Connection = "unknown";
  const outbox = useOutboxCounts();

  useHoardHook({ version, route: routePath(route), tab: route.tab, theme, connection, outbox });

  const goTab = useCallback((tab: Tab) => navigate({ tab, settings: false }), [navigate]);
  const openSettings = () => navigate({ tab: route.tab, settings: true }, true);
  // Back to where Settings was opened from; a deep link to /hoard/settings has nothing to go back to, so go Home.
  const closeSettings = () => (window.history.state?.hoard ? window.history.back() : goTab(route.tab));

  return (
    <div className="shell" data-theme={theme}>
      <MobileHeader connection={connection} onSettings={openSettings} />
      <main className="shell__main">
        {route.settings ? (
          <SettingsScreen onBack={closeSettings} />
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
