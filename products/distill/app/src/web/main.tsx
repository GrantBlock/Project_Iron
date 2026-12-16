// SPDX-License-Identifier: AGPL-3.0-only
// The web entry (web.html, index.html; T1, T13). Top level (no parent) it is the T1 web frame with no session: `web-no-token`, no request to
// any host. In a frame (Hoard's Distill screen) it asks the parent for a session (`distill:token-request`, to its own origin only, again every
// 500 ms for 10 s and then every 5 s until an answer comes, review r1) and takes only a `hoard:session` from the parent window and its own
// origin; a later one replaces the token (A: the host stays the first one). Then it draws the app on the configured web platform, adds the
// run-time Content-Security-Policy and saves every tab when the page is hidden. Nothing is stored.
import { web } from "../platform/web";
import { start } from "../start";
import { addRuntimeCsp } from "./csp";
import { TOKEN_REQUEST, parseSessionMessage } from "./handshake";
import { onPageHidden } from "./pageHidden";

const framed = (() => {
  try {
    return window.parent !== window;
  } catch {
    return true;
  }
})();

if (!framed) {
  start(web, "web", { web: { mode: "page", token: false, host: null } });
} else {
  let flush: () => Promise<boolean> = async () => true;
  // The way back to Hoard: every tab is saved first (Hoard may remove the frame at once, review r1 must-fix 1).
  const navigate = () => {
    void flush().finally(() => window.parent.postMessage({ type: "distill:navigate", to: "home" }, location.origin));
  };
  let stop = start(web, "web", { web: { mode: "frame", token: false, host: null, navigate } });
  let token: string | null = null;
  let host: string | null = null;
  let asking: ReturnType<typeof setTimeout> | undefined;
  const ask = (n: number) => {
    if (token !== null) return;
    window.parent.postMessage(TOKEN_REQUEST, location.origin);
    asking = setTimeout(() => ask(n + 1), n < 20 ? 500 : 5000);
  };
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent) return;
    const s = parseSessionMessage(e.data, e.origin, location.origin);
    if (!s) return;
    const first = token === null;
    token = s.token;
    if (!first) return;
    clearTimeout(asking);
    host = s.host ?? `${location.origin}/v1`;
    const h = host;
    try {
      addRuntimeCsp(h);
    } catch {
      /* a host that is not http(s) was refused by parseSessionMessage already */
    }
    // The configured platform (and the desktop modules it runs in the page) loads only once there is a session.
    void import("./platform")
      .then(({ createWebPlatform }) => createWebPlatform({ host: h, getToken: async () => token ?? "" }))
      .then((wp) => {
        stop();
        flush = wp.flush;
        stop = start(wp.platform, "web", { web: { mode: "frame", token: true, host: h, navigate, bridge: wp.members } });
        onPageHidden(() => void wp.flush());
      });
  };
  window.addEventListener("message", onMessage);
  ask(0);
}
