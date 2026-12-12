# T8 — Host API, Collide adapter, then Shatter adapter

**Level:** Must (Collide half), Should (Shatter half) · **Branch:** `frag/T8-host-adapters` · **Covers:** D2, D9, D14, D23, D-A12, Shatter D30–D34.

## Build
1. `packages/frag/`: the panel, prompt builder, engine client and packs as one in-process package with the Host API (`START.md` "Host API", `apiVersion "1.0"`); the Frag app uses it too.
2. Collide adapter (Frag adapter files only in `products/collide/app/`): toolbar button + docked right panel; captures Collide's viewing area with `capturePage`; Collide's tests still pass.
3. Shatter adapter (Frag adapter files only in `products/shatter/app/`): right sidebar parts — header (mark + Frag) on top, Clipboard and Copies (Shatter's), chat history newest at the bottom, message box fixed at the bottom; captures the active viewing area (web view or VNC frame), labelled "Shatter" + node:port; no capture while the VNC stream is stale; Pause capture; Pin answer to Shatter's Clipboard; threads per Shatter session. Pinned Frag version (D23).

## Acceptance
Host API contract tests; Collide and Shatter suites still pass; e2e in each host: the button/sidebar, a question with the fake engine, the capture shows only that host's viewing area.
