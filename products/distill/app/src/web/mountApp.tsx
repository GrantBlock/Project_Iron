// SPDX-License-Identifier: AGPL-3.0-only
// T13: the app half of mountDistill (loaded on demand by mount.ts): the configured web platform with the host page's session, drawn into the
// element. `flush` saves every tab (also when the page is hidden, and before the way back to Hoard); `stop` removes the app, stops every timer,
// aborts the requests in flight and closes IndexedDB.
import { start } from "../start";
import type { MountOptions } from "./options";
import { onPageHidden } from "./pageHidden";
import { createWebPlatform } from "./platform";
import type { Prefs } from "../shell/prefs";

export async function mountApp(element: HTMLElement, o: MountOptions): Promise<{ flush(): Promise<boolean>; stop(): Promise<void> }> {
  const getToken = o.host.getToken ? async () => String(await o.host.getToken!()) : async () => o.host.token!;
  const wp = await createWebPlatform({ host: o.host.url, getToken, libraries: o.libraries });
  const prefs: Prefs = { theme: o.theme, aura: (o.aura ?? "sage") as Prefs["aura"] };
  const onNavigate = o.onNavigate;
  // The way back to Hoard: the save of every tab starts now and the host page is told at once; an unmount it calls waits for that save.
  const navigate = onNavigate
    ? () => {
        void wp.flush();
        onNavigate({ to: "home" });
      }
    : undefined;
  const stopApp = start(wp.platform, "web", { element, prefs, web: { mode: "mount", token: true, host: o.host.url, navigate, bridge: wp.members } });
  const offHidden = onPageHidden(() => void wp.flush());
  return {
    flush: wp.flush,
    stop() {
      offHidden();
      stopApp();
      return wp.close();
    },
  };
}
