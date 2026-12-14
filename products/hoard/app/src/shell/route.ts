// Client routes under the base path. H1: one route per tab plus the Settings placeholder. H4 adds the computer
// detail under Home (`/hoard/computers/<id>`, A). Later tasks add each tab's own stack below its root
// (`/hoard/frag/<session>` …); the first segment names the tab, or a screen of the Home stack.
import { TABS, type Tab } from "./tabs";

export const BASE = "/hoard/";
export type Route = { tab: Tab; settings: boolean; /** S1a: the computer shown (Home stack). */ computer?: string };

export function parseRoute(pathname: string): Route {
  const rest = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : "";
  const [first, second] = rest.split("/");
  if (first === "settings") return { tab: "home", settings: true };
  if (first === "computers" && second) {
    try {
      return { tab: "home", settings: false, computer: decodeURIComponent(second) };
    } catch {
      return { tab: "home", settings: false };
    }
  }
  const tab = (TABS as readonly string[]).includes(first) ? (first as Tab) : "home";
  return { tab, settings: false };
}

export function routePath({ tab, settings, computer }: Route): string {
  if (settings) return `${BASE}settings`;
  if (computer) return `${BASE}computers/${encodeURIComponent(computer)}`;
  return tab === "home" ? BASE : `${BASE}${tab}`;
}
