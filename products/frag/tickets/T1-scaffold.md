# T1 — Scaffold `products/frag/app` from the Collide shell

**Level:** Must · **Branch:** `frag/run` · **Covers:** rename to Frag, Grant's standard Frag icon (2026-12-11; answers START.md D8), port 3700 (D15), chat in the right panel.

## Build (done 2026-12-11)
1. Copy the Collide shell exactly as Shatter's T1 did (`../shatter/tickets/T1-scaffold.md`): the T1 state of `products/shatter/app` is the Collide shell renamed, so it is the source.
2. Rename everything to Frag: `name: frag`, `productName: Frag`, `appId: com.blockconcepts.frag`, window title, tray tooltip, installer `Frag-Setup-${version}.exe`, user-data folder `Frag`, preload bridge `window.frag`, test hook `window.__frag`. Version `0.1.0` (A).
3. Icons: Grant's standard icons in `design/icons/` (white on umber `#5B3A29` outside the app; black/white marks; PNG and ICO rendered from them); copies in `app/electron/icons/`; inline `FragMark` (48 × 48) with `fill="currentColor"` inside the app.
4. Left panel: **Threads** with **Local** and **Shared** groups (D-A10, D17), empty.
5. Right panel: the **Frag chat** — header (mark + Frag), history newest at the bottom, message box fixed at the bottom. Stand-in engine until D1 is answered.
6. Settings: Frag host / Connected PC, default port 3700.

## Left out (A)
Reference harness (no Frag design screens yet). Default theme stays Aura Lichen, as Shatter (A).

## Acceptance
`pnpm test` 71/71, `pnpm lint`, `pnpm build`, `pnpm e2e` 8/8, `xvfb-run -a pnpm e2e:electron` 4/4 — all pass (2026-12-11).
