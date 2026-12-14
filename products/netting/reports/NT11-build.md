# NT11 build — Remote (Hrongar)

**Branch:** `netting/NT11-remote` · Tests: Lydia 57aa95d (not edited).

## Built
- `core/src/remote/sessions.ts`: POST/GET `/remote/sessions`, `/mode`, DELETE; `vnc.start` with a one-time password over the agent link; single-use 60 s tickets stored as SHA-256; wildcard binds refused; 30 min idle stop; revoke ends sessions; `remote.session.updated` events (no secrets).
- `core/src/remote/websockify.ts`: in-process bridge per session (adapter, spy-able); `raw.ts` refusals.
- `core/src/remote/ports.ts`: ports registry (`?mobile=1`), 15 s health probes via adapter, `port.added/updated/removed/status`, `/ports/{id}/open` host-only HttpOnly Secure cookie, `<id>.ports.[netting-host]` proxy for HTTP and WebSocket (strips Netting cookie and Authorization).
- `core/src/remote/index.ts`: wiring, one ticker, raw request/upgrade dispatch; `server.ts` registration lines only.
- `agent/src/vnc/index.ts`: `vnc.start/mode/stop`, tailnet-address bind only, UltraVNC/x11vnc/wayvnc selection, stop all on link drop; `allowVnc` (default off).

## Result
- Agent 83/83. Core remote: 28/35; 7 fail on a test-helper cursor clash (ISSUES 31). Assumptions: ISSUES 32.
