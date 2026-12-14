# Netting core — Progress

| Task | State | Notes |
|---|---|---|
| NT01 Scaffold core, agent, app; SQLite; SPDX; test hook | Done 2026-12-14 | Done (11:31Z): Vitest 12/12 (core 6, agent 1, app 2, SPDX 3), `pnpm build` green (tsc + vite); pnpm workspace, Fastify core on loopback with `node:sqlite` `meta` table, health, test hook off by default; Agent on 127.0.0.1:3800 with status; React shell + pure Electron window options (Electron not installed, A); review 1 round PASS; nits to ISSUES 6. |
| NT02 `netting-api` (OpenAPI 3.1 + zod) + `netting-client`; per-app contract suites | Done 2026-12-14 | Done (11:55Z): Vitest 559 after merging NT03 (netting-api 460: schemas, OpenAPI 3.1 with 111 operations, 8 per-app "Now" contract suites; netting-client 48), build green; `@netting/api` (zod, `endpoints` table, `openapi.yaml`) and DOM-free `@netting/client` (Bearer, 401/403 never retried + `revoked`, token redacted, Idempotency-Key, If-Match → `ConflictError`, SSE Last-Event-ID, equal-jitter 1→60 s) at repo root `packages/`, started from Hoard's draft (Hoard's folder untouched); review 1 round PASS; ISSUES 7, 9. |
| NT03 Identity: users, pairing, device tokens, scopes, revoke | Done 2026-12-14 | Done (11:50Z): Vitest 51 (39 NT03), build green; users and roles, single-use 10-min pairing codes, 256-bit device tokens stored as SHA-256 only, scopes per kind, auth before routing (only `/health`, `POST /devices/pair` public), 403 on missing scope, 429 after 5 wrong codes, revoke → 401 at once + Headscale node expiry (fake adapter); NT01 nits fixed (no `dataDir` in state, hook refused off loopback); review 1 round PASS; nits ISSUES 8. |
| NT04 Device registry: Headscale adapter, agent link, figures, roots, relayed browsing | Not started | Must |
| NT05 Event feed: SSE topics, Last-Event-ID | Not started | Must |
| NT06 Shared store: files, If-Match/412, versions, Trash, uploads, quota, export stub | Not started | Must |
| NT07 Clips: pins, relayed listing and Pull, text pin | Not started | Must |
| NT08 Session store: shatter, frag; append-only items | Not started | Stretch |
| NT09 AI router: claude, openai, local; config, Test; queue 2; no bodies in logs | Done 2026-12-14 | Done (12:00Z): Vitest 582 after merge, build green; `core/src/ai/` router: exactly the 8 SPEC actions, per-user service (claude, openai, local) with the key only in the secrets adapter, Test, chunked `text/plain` stream, queue of 2 per user, logs with ids, timing and token counts only, 409 `ai_not_configured`, 502 without upstream text; real service adapters are interfaces only (no network in tests); Planner-approved test-only fix ISSUES 10; review 1 round PASS; nits ISSUES 12. |
| NT10 Agent (Windows, Linux) | Not started | Must |
| NT11 Remote: VNC on request, websockify, ports | Not started | Stretch |
| NT12 Schedule store (Burst) | Not started | Stretch |
| NT13 Desktop app: shell, taskbar, tab bar, hub D1–D8 | Done 2026-12-14 | Done (12:02Z): Vitest 26 app tests (608 total after merge), `vite build` green; one-window React shell: upper tab bar of the active app, lower taskbar Netting, Shatter, Collide, Frag, Jolt, Distill, Burst (no Hoard) with arrow/Home/End keys, hub tabs Devices, Services, Storage, AI, Remote, Users, This PC from the injected `@netting/client`, unreachable banner with Retry and AI hidden (D6), 401 → pairing; `window.__netting` absent from the production bundle; review 1 round PASS. Follow-ups (ISSUES 13, 14): D2 launcher, D5 first-run, D7 conflict window absent; D4 basic; D8 and Remote placeholders; PC name in the tray. |
| NT14 Install: host `.deb`, Agent installers, guide | Not started | Must |
| NT15 Security suite | Not started | Must |
| NT16 Handoff for 1a | Not started | Must, last of 1a |
| V1–V9 Voice (Run 1b) | Not started | After 1a |
