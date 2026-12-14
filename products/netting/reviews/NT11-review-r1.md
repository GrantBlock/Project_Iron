# NT11 review r1 (Farengar, Reviewer Team A)

Branch `netting/NT11-remote`, head 66cc33b7. `pnpm test` 1066 passed, 16 todo, 0 failed; `pnpm build` clean.
Checked against `tickets/NT11.md`, TEST-CONTRACT NT11, SPEC 2.9, 3.2, 4, HANDOFF NA11, `reports/NT11-build.md`, ISSUES 31-32.

**Verdict: CHANGES (3 blocking).**

## Blocking

**B1. Core connects to whatever host the Agent reports (SSRF).** `acceptableTarget()` in `core/src/remote/sessions.ts` refuses only wildcard binds. A compromised or hostile Agent (any user's PC token carries `remote`) can answer `{ host: "127.0.0.1" | "169.254.169.254" | <LAN host>, port }` and core's websockify (`net.connect` in `websockify.ts`) then bridges the ticket holder to that address. SPEC 2.9 says the bridge goes only to the session's PC on the tailnet. Fix: accept only a tailnet address (IPv4 100.64.0.0/10, IPv6 fd7a:115c:a1e0::/48), ideally equal to the device's own address when `resolveHost` has one; reject loopback, link-local, private, multicast. Apply the same check to the `resolveHost()` result in `ports.ts` (`check`, `probe`) so the proxy and probes can only reach tailnet addresses. Tests currently use 127.0.0.1 for the fake agent and ports adapter; Lydia needs a test-only allow hook or tailnet-range fixtures, plus tests for 127.0.0.1, 169.254.x and a LAN address (502, nothing connected).

**B2. Default process adapter can start VNC with no password.** `processVnc()` in `agent/src/vnc/index.ts`: for `wayvnc` the args are `[bind, port]` and for `ultravnc` `["-run"]`; the password is written to stdin, which neither reads. The server then listens on the tailnet address unauthenticated, against SPEC 2.9 "one-time password" and NA11. For x11vnc, `-passwdfile /dev/stdin` is unverified ((A), untested). Fix: fail closed. `start` rejects (`vnc-failed`) for any kind that cannot be given the password; supply the password to wayvnc (`--config` with a 0600 temp file removed after start, or its auth options) and UltraVNC by a route that is not logged or left on disk; keep `-once` and `-viewonly` as now. Also `nextPort++` never reuses or checks a free port (collision after a failed start). Add a unit test with a fake `spawn` asserting no spawn happens without a password channel.

**B3. A port's upstream can set a cookie for every port host.** `handleRequest` pipes upstream `Set-Cookie` headers back unchanged. An upstream sending `Domain=ports.[netting-host]` is accepted by the browser (parent of the request host), so that cookie then goes to every other `<id>.ports.` host and on to those upstreams (`cookies()` forwards the non-Netting ones), and it can also shadow `netting_port`. This breaks "per-port cookie scope, no cross-port cookie". Fix: on responses, drop the `Domain` attribute from every `Set-Cookie` (and refuse any upstream cookie named `netting_port`). Add a test with an upstream that sets `Domain=`.

## What passed

- VNC only on request; password random 12 bytes per session, sent only in `vnc.start`, never returned, listed, stored or put in events; Agent logs session id and mode only; Agent binds the tailnet address, refuses empty or wildcard (both ends), VNC off unless `allowVnc`; `stopAll` when the link drops.
- Tickets: 32 random bytes, SHA-256 stored, `timingSafeEqual`, 60 s from start, single-use (`ticketUsed` set before upgrade), need `state live` plus a bridge; session id is looked up in the in-memory map, so `deviceId` and `port` never reach the bridge from the client. Ticket is per session and the session is created by an authenticated `remote` caller.
- Control: owner or admin (admin needs the `admin` scope too) at create and at `/mode`; default view-only; switch is an explicit call relayed as `vnc.mode`.
- Idle 30 min on the injected clock, both directions count as activity; ws close ends session, bridge and Agent (`vnc.stop`); `onRevoke` wired in `server.ts` for the PC and the client device; shutdown closes bridges.
- Proxy: Host parsed by suffix with an id regex `[a-z0-9-]{1,63}` (`a.b.ports.x`, `evil-ports.x`, trailing dot all fail or fall through); host-only cookie, HttpOnly, Secure, SameSite=Lax, no Domain; SHA-256 stored, 12 h, bound to a non-revoked device and to its port id (another port's cookie is 401); `Authorization`, `Host` and the Netting cookie are not forwarded; WS upgrade runs the same `check`; `showOnPhones` false is 404; upstream host comes only from `resolveHost(p.device_id)` (but see B1).
- Probes: one in flight per port, next due 15 s on the fake clock; `GET /ports?mobile=1` filters `showOnPhones`; `proxyUrl` only when shown.
- **ISSUES 31 helper fix (66cc33b7) is clean.** The diff touches only `fakeAgent()` in `core/test/remote/helpers.ts`: a private cursor over `link.frames` replaces `link.next()`, same 600 s lifetime, same filter. No test file changed, no assertion weakened or removed, and the 7 tests that failed now pass. Nit: it polls every 10 ms.

## Nits (not blocking)

1. N1: `POST /remote/sessions` 201 omits `wsPath` (TEST-CONTRACT NT11 line "RemoteSession plus ticket and wsPath"); tests build the path themselves. Add it.
2. N2: The VNC password is never given to the client, so noVNC cannot answer the RFB password challenge unless the bridge injects it. Question for the Planner (SPEC 2.9 / ISSUES 32): who carries the password to noVNC? Perhaps core should perform the RFB auth server-side.
3. N3: The ticket travels in the query string (may appear in access logs of any front proxy); consider `Sec-WebSocket-Protocol` carrying it.
4. N4: No cap on concurrent sessions per device or per user; one `remote` token can start many VNC servers. Suggest 1 live per device (A).
5. N5: `fwdHeaders` forwards hop-by-hop and `proxy-authorization`, and adds no `x-forwarded-*`; strip `proxy-authorization`, `connection` tokens (except for WS upgrade) and `te`.
6. N6: Ports `/open` and the proxy never re-check that the cookie's user still exists or keeps `ports`; a demoted user keeps a cookie up to 12 h (device revoke does kill it). Same for a control session after the owner or admin role is lost (mode is not re-checked).
7. N7: `tls.connect(..., { servername: c.host })` with an IP literal triggers a Node warning; omit `servername` for IPs. An upstream that drops after the 101 is not logged.
8. N8: `acceptableTarget` hostname regex still allows DNS names; once B1 is fixed only IPs should pass.
9. N9: A session in `failed` or `ended` stays in the map forever (memory only); prune after a while.

Questions for Grant: none that block; N2 needs the Planner's answer.
