# T7 — Standalone viewing area for files and web pages; Shared host sync on 3700

**Level:** Must · **Branch:** `frag/T7-standalone-host` · **Covers:** D13, D-A8, D15, D19, D21, D22, improvement 9.

## Build
1. Viewing area **Open file** (image, PDF, Markdown) and **Open web page** (URL) beside Take shot and Add photo; the opened item joins the session like a photo and Frag sees it (for a web page or PDF: a capture of the viewing area with `capturePage`). Never captures other apps' windows from these.
2. `packages/scope/` host part: Frag host mode serves `Frag/Shared/` on port 3700 (access password as Collide; binds 127.0.0.1 unless the tailnet address is known, as Shatter (A)); Connected PCs sync Shared threads (≤ 5 s), keep a read cache, queue changes while the host is away and show "waiting for host"; each Shared thread shows its owner PC and last change.
3. `docs/LOCAL-SHARED.md` at repo level (improvement 8).

## Acceptance
Unit: server, client, queue, cache with fakes. Electron/Node e2e: three instances on one machine (host 3700, two Connected on their own data folders): a thread shared on one opens on the others within 5 s; host stopped → "waiting for host", queued change arrives after restart.
