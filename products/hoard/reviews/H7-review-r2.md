# H7 review r2 (Farengar, Reviewer Team A)

Reviewed the diff `10b127a..HEAD` for `products/hoard` (01004ce, `e2e/h7r1-coder.spec.ts`, H7-build.md "For the Netting core team"). `pnpm lint` pass, `pnpm test` 236/236 pass. e2e not run (as instructed).

## Verdict: PASS

## r1 must-fix status
1. proxyUrl origin: fixed. `checkProxyUrl` (`ports/framing.ts`) requires https (http only for a `localhost` server), host exactly `<opened id>.ports.<server host>`, same port, no userinfo, never Hoard's or the server's origin. It runs before the view gets a URL, so neither `src` nor `href` can see an unchecked value. Refusal closes the view and shows `port-open-error`. Unit tests cover all r1 cases (own origin, other host, `javascript:`, `data:`, suffix-spoof, wrong id) plus subdomain-of-id, userinfo, ports, scheme. e2e covers five hostile `/open` answers.
2. Cache overwrite: fixed. Events before the first list or during a fetch are replayed into the server list; `save` only when `fresh` (server list, not `fromCache`). Three store unit tests (events-before-list, cached list, no list).

## r1 nits
3, 4, 6, 7 done (stale list shown as unknown with "as of", Reload re-probes and is enabled when refused, `noreferrer`, `referrerPolicy`, `allow=""`, `e.source` check). 5 is in the Netting change list (CORS for the probe, cookie scoping, exact proxyUrl shape, `lastChecked`); Grant to note that unframable apps rely on Open in browser.

## Deferred nits (not blockers)
- Port ids are matched by `^[a-z0-9-]+$`; a Netting id with other characters (uppercase, underscore) would be refused as unsafe. Confirm Netting's id format when the contract is finalised.
- `checkProxyUrl` forces the proxy URL scheme to equal the server's; fine now, revisit if the proxy is ever on a different port or scheme.
- The e2e hostile list does not include `data:` or userinfo (unit-covered).
