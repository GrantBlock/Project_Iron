# Frag — Progress

| Task | State | Notes |
|---|---|---|
| T1 Scaffold from the Collide shell, names, icon, chat in the right panel | Done 2026-12-11 | Branch `frag/run`. Then: no left panel, Appearance and Settings in the top bar, chat collapse. |
| T2 The Frag circle: snapshot the screen | Done 2026-12-11 | Always-on-top circle; minimizes Frag, snapshots the screen, opens the chat with it attached. |
| T3 Shots in the viewing area: the session | Done 2026-12-11 | Take shot button, circle only while minimized, one tab, strip, Add photo, New session. |
| T4 Engine adapter (Netting core stub + direct Claude) | Done 2026-12-12 | Squash of `frag/T4-engine`: Vitest 195, e2e 11, Electron 11, lint/build clean; review 1 round (7 fixes + nits); ISSUES 3–5 |
| T5 Prompt builder and packs | Done 2026-12-12 | Squash of `frag/T5-prompt-packs`: Vitest 242, e2e 11, Electron 11, lint/build clean; review 1 round; ISSUES 6–8 |
| T6 Ask panel | Done 2026-12-12 | Squash of `frag/T6-ask-panel`: Vitest 333, e2e 15, Electron 14, lint/build clean; review 1 round; ISSUES 9–10 |
| T7 Standalone viewing area + Shared host sync | Done 2026-12-12 | Squash of `frag/T7-standalone-host`: Vitest 433, e2e 15, Electron 16, lint/build clean; review 1 round; ISSUES 11–14 |
| T8 Host API, Collide and Shatter adapters | Done 2026-12-12 (T8a Collide, T8b Shatter) | T8a squash of `frag/T8-host-adapters`: Frag 465/15/16, Collide 701 unit, 119/2 browser e2e (pre-existing headerT50), 36 Electron; review 1 round; ISSUES 15–16. T8b squash of `frag/T8b-shatter`: Shatter 634 unit, 106 browser e2e, 24 Electron (pixel test); Frag 476/15/16; Collide 701; review 1 round; ISSUES 17–18 |
| T9 Threads per document, retention | Done 2026-12-12 | Squash of `frag/T9-threads-retention`: Vitest 526, e2e 15, Electron 17, lint/build clean; review 1 round; ISSUES 19–21 |
| T10 Character picker | Done 2026-12-12 | Squash of `frag/T10-character-picker`: Vitest 558, e2e 19, Electron 17, lint/build clean; review 1 round; ISSUES 22 |
| T11 Settings | Done 2026-12-12 | Squash of `frag/T11-settings`: Vitest 577, e2e 24, Electron 17, lint/build clean; review passed (nits only); ISSUES 23 |
| T12 Test builds | Done 2026-12-12 | Full suites in Frag, Collide, Shatter; Linux unpacked builds of all three; results in TESTER-NOTES "Run 1 final suites (T12)" |
