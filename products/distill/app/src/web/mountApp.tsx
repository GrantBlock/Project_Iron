// SPDX-License-Identifier: AGPL-3.0-only
// T13: the app half of mountDistill (loaded on demand by mount.ts): the configured web platform with the host page's session, drawn into the
// element; the returned function removes the app, stops every timer and request and closes IndexedDB.
import { start } from "../start";
import type { MountOptions } from "./options";
import { createWebPlatform } from "./platform";
import type { Prefs } from "../shell/prefs";

export async function mountApp(element: HTMLElement, o: MountOptions): Promise<() => void> {
  const getToken = o.host.getToken ? async () => String(await o.host.getToken!()) : async () => o.host.token!;
  const wp = await createWebPlatform({ host: o.host.url, getToken, libraries: o.libraries });
  const prefs: Prefs = { theme: o.theme, aura: (o.aura ?? "sage") as Prefs["aura"] };
  const stop = start(wp.platform, "web", { element, prefs, web: { mode: "mount", token: true, host: o.host.url, navigate: o.onNavigate ? () => o.onNavigate!({ to: "home" }) : undefined } });
  return () => {
    stop();
    wp.close();
  };
}
