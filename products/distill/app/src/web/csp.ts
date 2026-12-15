// SPDX-License-Identifier: AGPL-3.0-only
// T13 review r1 should-fix 2 (ISSUES 89, A): the Content-Security-Policy of the page Distill owns (Hoard's frame, or the page opened on its own).
// The built index.html and web.html carry WEB_STATIC_CSP as a meta (vite.web.config.ts); once the host is known the entry adds webCsp(host) as
// a second meta, which also lets connections go to the page itself and the host's origin only. A host page that mounts Distill keeps its own
// policy (a meta written by Distill would bind Hoard's own page). No default-src, no unsafe-eval.
export const WEB_STATIC_CSP = "object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'";

/** The run-time policy for a host address (an absolute http(s) URL); only its origin is let through. Throws for anything else. */
export function webCsp(hostUrl: string): string {
  let u: URL;
  try {
    u = new URL(hostUrl);
  } catch {
    throw new Error("webCsp: the host must be an absolute http(s) address");
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !/^https?:\/\//i.test(hostUrl)) throw new Error("webCsp: the host must be an absolute http(s) address");
  return `${WEB_STATIC_CSP}; connect-src 'self' ${u.origin}`;
}

/** Adds the run-time policy to the page (once per host origin). */
export function addRuntimeCsp(hostUrl: string): void {
  const policy = webCsp(hostUrl);
  for (const m of document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')) if (m.getAttribute("content") === policy) return;
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = policy;
  document.head.appendChild(meta);
}
