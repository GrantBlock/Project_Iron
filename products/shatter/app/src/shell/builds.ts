// S13: where the Project Iron builds section's launcher answers come from (the pattern of ports.ts / savedChats.ts).
//   - desktop app: window.shatter.builds (main calls this PC's demo launcher; the page sends app names only);
//   - dev build only, with ?fake and no window.shatter: the in-page fake launcher (buildsFake.ts,
//     window.__shatterFake.builds), loaded with a dynamic import inside an import.meta.env.DEV branch so a production
//     build drops it;
//   - any other browser: no backend (the section shows offline).
import type { BuildApp, BuildsStatus, ShatterBridge } from "../native/bridge";

export interface BuildsBackend {
  status(): Promise<BuildsStatus>;
  start(name: string): Promise<unknown>;
  stop(name: string): Promise<unknown>;
  /** The dev fake installs its test door on the backend the shell keeps, and removes it on close. */
  activate?(): void;
  close?(): void;
}

/** The app's page: http://localhost:<port><path>. */
export const buildUrl = (app: Pick<BuildApp, "port" | "path">) => "http://localhost:" + app.port + app.path;

export function desktopBuilds(api: ShatterBridge["builds"]): BuildsBackend {
  return {
    status: () => api.status(),
    start: (name) => api.start(name),
    stop: (name) => api.stop(name),
  };
}

/** The test-only fake is wanted: dev build, not Electron, ?fake. */
export const wantsFakeBuilds = (search: string, dev: boolean, bridge: unknown) => dev && !bridge && new URLSearchParams(search).has("fake");

export async function loadBuildsBackend(search: string, bridge: Partial<ShatterBridge> | undefined): Promise<BuildsBackend | null> {
  if (bridge?.builds) return desktopBuilds(bridge.builds);
  if (bridge) return null;
  if (import.meta.env.DEV && wantsFakeBuilds(search, true, bridge)) {
    const { createFakeBuilds } = await import("./buildsFake");
    return createFakeBuilds(window);
  }
  return null;
}
