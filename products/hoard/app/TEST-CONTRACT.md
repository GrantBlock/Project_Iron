# H1 test contract (Lydia -> Hrongar)

The H1 tests (`test/`, `e2e/`) are the definition of done. Do not edit them; ask for a change in `ISSUES.md`. Everything below is what they look for.

## Commands and ports
- `pnpm test` = `vitest run` (jsdom). `pnpm e2e` = `playwright test` (Chromium, projects `phone-390` 390x844 and `phone-360` 360x800).
- Playwright `webServer` runs `pnpm build && node fake/server.mjs`. The fake listens on `HOARD_FAKE_PORT` (default **4318**) on all loopback names, serves `dist/` under **`/hoard/`** (unknown `/hoard/*` paths fall back to `index.html`; service worker file and manifest served with correct types) and `GET /api/v1/health`. `GET /api/v1/health` -> `{ ok: true, version: string, uptimeS: number, diskFreeBytes: number > 0, relay: <any>, path: "direct" }`. `pnpm fake` = `node fake/server.mjs`. `baseURL` is `http://localhost:4318`.
- The tests need `pnpm lint`/`tsc` config from you (`tsconfig.json`, `eslint.config.js`, `vite.config.ts` with `base: "/hoard/"`, `index.html`); I only wrote package.json, vitest and playwright configs.

## Files
| What | Path |
| --- | --- |
| Tokens | `src/design/tokens.css`: `--accent: #9A7420; --accent-bright: #d6b25e; --surface-page: #141416; --surface-app: #1e1e20; --surface-raised: #29292c; --text: #ececed; --text-muted: #9d9da3;` plus an `@media (prefers-color-scheme: light)` block. No `http(s)://` in it. |
| Mark | `src/components/HoardMark.tsx`, named export `HoardMark` (no required props). Renders `<svg data-testid="hoard-mark">`; every `<path d>` byte-identical to `design/app-icons/Hoard/black-on-transparent/hoard-icon-512.svg`, in order; `fill="currentColor"`, no `#rrggbb` fill. |
| App | `src/App.tsx`, default export; installs `window.__hoard` when mounted. Theme resolved at mount (and not at import). |
| Manifest | `public/manifest.webmanifest`, linked with `<link rel="manifest">`. `name` "Hoard", `start_url` "/hoard/", `display` "standalone", `theme_color`/`background_color` `#rrggbb`, icons with `sizes` `192x192` and `512x512` (PNG) and a 512x512 icon whose `purpose` contains `maskable`. Icon `src` relative to the manifest or `/hoard/...`. |
| Icons | `public/icons/` = byte copies of every file in `design/app-icons/Hoard/white-on-gold/` (same file names: `favicon-16/32/48/180/192/512.png`, `favicon.ico`, `favicon.svg`, `hoard-icon-512.svg`). Page has `<link rel~="icon">` and `<meta name="theme-color">`. |
| Fonts | `public/fonts/overpass.woff2`, `public/fonts/overpass-mono.woff2`: byte copies of `products/netting/desktop/apps/hoard/assets/`; loaded via `@font-face` from the app's own origin. |

## `window.__hoard.state()`
`{ version: string (non-empty), route: string, tab: "home"|"jolt"|"frag"|"ports", theme: "dark"|"light", connection: "unknown" }`. Extra keys allowed. Starts `tab: "home"`; `theme` is `"dark"` unless the system prefers light.

## data-testid
- `mobile-header` containing `hoard-mark`, the text HOARD, `status-dot`, `avatar-button`.
- `tab-bar` containing `tab-home`, `tab-jolt`, `tab-frag`, `tab-ports`: text exactly Home / Jolt / Frag / Ports (any case); equal widths (within 2px), each >= 44px high; the active one has `aria-current="page"`, the others not.
- `screen-home|jolt|frag|ports`: the visible screen of the active tab. `empty-state` visible on Jolt, Frag, Ports.
- Home: `home-heading` (text "WHAT ARE WE TESTING TODAY?", any case, whitespace-normalised); `action-card` x3 in order: "Ask Frag about a session", "Photo to Jolt", "Open a port" (each >= 44px high). `home-heading` is absent from other tabs.
- `composer` (light island): visible, in the viewport, above `tab-bar`, below the last card. `tab-bar` always in the viewport.
- DOM order top to bottom on Home: header, heading, cards, composer, tab bar.

## Layout and network
- No horizontal scroll (`documentElement` and `body`) at 360px wide with `html { font-size: 200% }` on every tab; use rem/flex-wrap, not fixed px widths.
- Every request (page, service worker, fonts) goes to the fake origin; nothing else, not even a CDN `<link>`. Service worker only in production builds.

## Reference test
`e2e/ref.spec.ts` (`@ref`) writes `reports/H1/Home-design-402x874.png` and `Home-app-402x874.png` (project `phone-390` only). The board is served by a tiny static server inside the test; 404s for `/_blob/*` are expected.

## Service worker (`e2e/sw.spec.ts`)
In the production build the SW controls the page; Cache Storage holds `/hoard/` (index.html), the main JS and CSS bundles and `manifest.webmanifest`; no cache entry URL contains `/api/` or `/__fake/` after `fetch("/api/v1/health")`; with `context.setOffline(true)` a reload still shows `mobile-header` and `tab-bar`. SW network requests are visible to `context.on("request")` (`request.serviceWorker()` non-null) in Chromium, so `allowlist.spec.ts` does cover them.
