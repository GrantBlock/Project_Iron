# H7 review r1 (Farengar, Reviewer Team A)

Diff `hoard/run...hoard/H7-ports`. Checked: lint pass, unit tests pass, build pass, `e2e/h7-ports.spec.ts` 36/36 (`HOARD_FAKE_PORT=4338`). Full e2e not run (h3r1-coder.spec.ts port 4318 is a known unrelated failure).

## Verdict: CHANGES

## Must-fix
1. **proxyUrl origin is not validated (`src/App.tsx` `isWebUrl`, `PortScreen.tsx`).** Only `http:`/`https:` is checked. The frame is sandboxed with `allow-scripts allow-same-origin`, which is safe only because the port origin differs from Hoard's. A response with `proxyUrl` = Hoard's own origin (or any arbitrary host) gets a same-origin frame that can read Hoard's IndexedDB (device token, cache); an arbitrary host breaks SPEC success criterion 9 / Connection model 3. Require, before setting the view and before rendering `href`/`src`: `https:` and host `<id>.ports.<netting-host>` (the id equal to the opened port's id, netting-host = the paired server's host, exact single label), or in the fake `http:` and `<id>.ports.localhost`; never `location.origin`. Otherwise treat as open-failed. Add a unit test (own origin, other host, `javascript:`, `data:`, `https://x.ports.localhost.evil.com`, wrong id) and an e2e with a hostile `/open` answer.
2. **Cache overwritten by partial lists (`ports/store.ts` `onEvent`/`save`).** Every port event calls `save(applyPortEvent(state.ports, e))`. Before the first list (state empty) a `port.status`/`port.removed` event saves `[]`, and a `port.added` saves a one-port list, over the real cached list. If the following refresh then fails (flaky link, offline start), the cache is lost or partial. Same class as H4 (events before first list). Save only once `loaded` is true and the list came from the server (not `fromCache`), or write the cache from the refresh result only. Add a store unit test for this.

## Nits
3. `fromCache` from `client.ports()` is ignored: stale health dots are shown as live when the server is down. Label them as of the cache time or show them as unknown.
4. Reload does not re-probe the framing headers, and a slow app (> 8 s to `load`) gets the "won't open" card with Reload disabled; the user must back out and reopen. Allow Reload from the refused card, or re-probe on reload.
5. The HEAD probe works only if Netting's proxy sends `Access-Control-Allow-Origin: <Hoard origin>`, `Allow-Credentials: true` and `Expose-Headers: x-frame-options, content-security-policy`, and answers HEAD. Without these a refusing app shows Chromium's error page and `portView.status` is `open`. The ask is logged in ISSUES 18; put it in the Netting change list too, and tell Grant that unframable apps then rely on the bar's Open in browser. Check the credentialed probe also against the real cookie design: the open cookie must be scoped (Domain) so the port subdomains receive it, and a cookie set by the Netting host cannot set a cookie for a child subdomain. Flag to Netting.
6. Add `noreferrer` to the two Open in browser links (Hoard URL leaks as Referer), and `referrerpolicy="no-referrer"` on the iframe. `sandbox` is as designed (no top navigation); consider an explicit empty `allow` so the frame gets no camera/mic/geolocation delegation.
7. The `message` handler checks `e.origin === port origin` (good), but any frame script can fake `securitypolicyviolation` and force the refused card; harmless, noting only. Also check `e.source` is the iframe's `contentWindow`.
8. The `pushState` on open uses `location.pathname` and drops any search/hash; fine today, keep an eye if routes use them.
9. Port health dot is not colour-only (text "Up/Down/Unknown" beside it, `aria-hidden` dot), rows and bar buttons are 44px: OK.

## Confirmed fine
- Device token: only the typed client adds `Authorization`, only to the Netting origin. The probe is a plain `window.fetch` with `credentials: include` (port-origin cookies only), the frame `src` has no token, no `postMessage` to the frame, no Hoard cookie. The e2e checks the port log for Authorization.
- Open in browser and refused-card links use `target=_blank rel=noopener`.
- Offline: no `/open`, notice shown, list stays; `/open` sent once with `retries: 0`.
- Live list: per-open refetch with events during the fetch re-applied; `port.added` with `showOnPhones: false` removes; `port.status` and `port.removed` for unknown ids are no-ops.
- Fake WebSocket (hand-written RFC 6455 in `fake/portproxy.mjs`): test-only code, masked-frame check, no extensions, bound to `*.ports.localhost` hosts; acceptable. Unbounded frame length is only a test-fake concern.
- `localhost-dns.ts`: loaded only from `playwright.config.ts`, patches `dns.promises.lookup` for `*.localhost` only, not in the app bundle; test-only.
- Allowlist rule in the spec is strict (anchored regex, rule itself tested). Tests not weakened; the only existing-test edit (`shell.spec.ts` empty-state on Ports) is Planner-approved (ISSUES 17).
- Test gap beyond items 1 and 2: no test for a hostile `proxyUrl`, and none for events arriving before the first list.
