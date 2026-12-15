// SPDX-License-Identifier: AGPL-3.0-only
// The web entry (web.html, index.html; T1, T13). Top level (no parent) it is the T1 web frame with no session: `web-no-token`, no request to
// any host. In a frame (Hoard's Distill screen) it asks the parent for a session (`distill:token-request`, to its own origin only) and takes
// only a same-origin `hoard:session` answer, a late one too; then it draws the app on the configured web platform. Nothing is stored.
import { web } from "../platform/web";
import { start } from "../start";
import { TOKEN_REQUEST, parseSessionMessage } from "./handshake";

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
  const navigate = () => window.parent.postMessage({ type: "distill:navigate", to: "home" }, location.origin);
  let stop = start(web, "web", { web: { mode: "frame", token: false, host: null, navigate } });
  let taken = false;
  const onMessage = (e: MessageEvent) => {
    if (taken || e.source !== window.parent) return;
    const s = parseSessionMessage(e.data, e.origin, location.origin);
    if (!s) return;
    taken = true;
    window.removeEventListener("message", onMessage);
    const token = s.token;
    const host = s.host ?? `${location.origin}/v1`;
    // The configured platform (and the desktop modules it runs in the page) loads only once there is a session.
    void import("./platform").then(({ createWebPlatform }) => createWebPlatform({ host, getToken: async () => token })).then((wp) => {
      stop();
      stop = start(wp.platform, "web", { web: { mode: "frame", token: true, host, navigate } });
      window.addEventListener("pagehide", () => {
        stop();
        wp.close();
      });
    });
  };
  window.addEventListener("message", onMessage);
  window.parent.postMessage(TOKEN_REQUEST, location.origin);
}
