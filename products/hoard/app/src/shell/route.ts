// Client routes under the base path. H1: one route per tab plus the Settings placeholder. H4 adds the computer
// detail under Home (`/hoard/computers/<id>`, A); H13 the Distill screen (`/hoard/distill`, A). Later tasks add each tab's own stack below its root
// (`/hoard/frag/<session>` …); the first segment names the tab, or a screen of the Home stack.
import { TABS, type Tab } from "./tabs";

export const BASE = "/hoard/";
export type Route = {
  tab: Tab;
  settings: boolean;
  /** S1a: the computer shown (Home stack). */
  computer?: string;
  /** H13: the Distill screen (`/hoard/distill`, A), full screen over Home; Distill's own build lives at `/hoard/distill/`. */
  distill?: boolean;
  /** S3 (H6): the Frag session whose thread is open (`/hoard/frag/<id>`). */
  session?: string;
};

export function parseRoute(pathname: string): Route {
  const rest = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : "";
  const [first, second] = rest.split("/");
  if (first === "settings") return { tab: "home", settings: true };
  if (first === "distill") return { tab: "home", settings: false, distill: true };
  if (first === "computers" && second) {
    try {
      return { tab: "home", settings: false, computer: decodeURIComponent(second) };
    } catch {
      return { tab: "home", settings: false };
    }
  }
  if (first === "frag" && second) {
    try {
      return { tab: "frag", settings: false, session: decodeURIComponent(second) };
    } catch {
      return { tab: "frag", settings: false };
    }
  }
  const tab = (TABS as readonly string[]).includes(first) ? (first as Tab) : "home";
  return { tab, settings: false };
}

export function routePath({ tab, settings, computer, session, distill }: Route): string {
  if (settings) return `${BASE}settings`;
  if (distill) return `${BASE}distill`;
  if (computer) return `${BASE}computers/${encodeURIComponent(computer)}`;
  if (tab === "frag" && session) return `${BASE}frag/${encodeURIComponent(session)}`;
  return tab === "home" ? BASE : `${BASE}${tab}`;
}
