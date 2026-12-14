# T4 — Engine adapter: Netting core stub + direct Claude; AI hidden when neither

**Level:** Must · **Branch:** `frag/T4-engine` · **Covers:** D1 (Grant 2026-12-12), improvement 6, R1, R2. Spec: `../SPEC.md` "Engine". (A) contract: `../ISSUES.md` 3.

## Build
1. `src/native/engine.ts` (main process, fakes passed in): `status()` → `{ route: "netting" | "claude" | "off", detail }`, re-checked on start, on Settings save and every 60 s (A). Netting first (`GET <nettingHost>/v1/health`, 2 s timeout), then the Claude Code CLI (binary from Settings `claudePath`, else PATH; env `FRAG_CLAUDE_BIN` in tests only, ignored by a packaged app; signed in = `claude auth status` exit 0 (A)), else `off`.
2. `ask({ prompt, imagePath? })`: Netting route → Draft `POST /v1/ai/run { action: "frag.ask", input: { prompt, images: [path] }, stream: true }` (stub; streamed text joined). Claude route → `claude -p --output-format json` with the prompt on stdin, the image path inside `<user data>/Local/captures/` only (any other path refused), working directory the captures folder, no write tools (`--allowedTools Read` (A)), 60 s timeout, then kill.
3. Errors in plain words: CLI missing, signed out, over limit (exit text names a limit), timeout (60 s), Netting host error. Answers parsed as `{ answer, seen[], assumed[] }`; non-JSON text = the answer, empty lists.
4. IPC `frag:engine-status`, `frag:engine-ask`; `window.frag.engine`. Browser build: `off` ("AI off in the browser").
5. UI: status bar `Engine: Netting core` / `Engine: Claude (this PC)` / `AI off`. When `off`, the chat hides Send and the message box shows "AI is off: no Netting host is reachable and this PC is not connected to Claude." Replaces the stand-in engine (`chat.ts` `placeholderEngine` stays for tests).
6. Settings (This computer): `Netting host` (empty, placeholder `[netting-host]`) and `Claude Code path` (optional).

## Acceptance
Unit tests with a fake `claude` script and a fake Netting server cover every route and error state; Shell shows the three statuses; e2e (browser) shows AI off and no Send; Electron e2e with `FRAG_CLAUDE_BIN` pointing to the fake: status Claude, a question returns the recorded answer with its shot. No real `claude` runs.
