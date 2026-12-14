// Client routes under the base path. H1: one route per tab plus the Settings placeholder. Later tasks add each tab's
// own stack below its root (`/hoard/frag/<session>` …); the first segment always names the tab.
import { TABS, type Tab } from "./tabs";

export const BASE = "/hoard/";
export type Route = { tab: Tab; settings: boolean };

export function parseRoute(pathname: string): Route {
  const rest = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : "";
  const first = rest.split("/")[0];
  if (first === "settings") return { tab: "home", settings: true };
  const tab = (TABS as readonly string[]).includes(first) ? (first as Tab) : "home";
  return { tab, settings: false };
}

export function routePath({ tab, settings }: Route): string {
  if (settings) return `${BASE}settings`;
  return tab === "home" ? BASE : `${BASE}${tab}`;
}
