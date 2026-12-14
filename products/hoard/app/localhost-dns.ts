// H7: `<port-id>.ports.localhost` for the tests' own HTTP client (Playwright's `request`, which runs in the test
// worker). Chromium resolves every `*.localhost` name to loopback (RFC 6761), and so does systemd-resolved, but a
// plain glibc resolver (a container without systemd-resolved) does not. This makes Node agree with the browser for
// `*.localhost` only; every other name resolves as before. Loaded by playwright.config.ts, so it runs in each worker.
import dns from "node:dns";

const isLocalhostName = (h: string) => /\.localhost\.?$/i.test(h);
type LookupAll = (hostname: string, options?: dns.LookupAllOptions | dns.LookupOptions | number) => Promise<dns.LookupAddress[] | dns.LookupAddress>;

const original = dns.promises.lookup.bind(dns.promises) as LookupAll;
const patched: LookupAll = async (hostname, options) => {
  if (!isLocalhostName(hostname)) return original(hostname, options);
  const o = typeof options === "number" ? { family: options } : (options ?? {});
  const family = o.family === 6 || o.family === "IPv6" ? 6 : o.family === 4 || o.family === "IPv4" ? 4 : 0;
  const v4 = { address: "127.0.0.1", family: 4 };
  const v6 = { address: "::1", family: 6 };
  const list = family === 6 ? [v6] : family === 4 ? [v4] : [v4, v6];
  return "all" in o && o.all ? list : list[0];
};
(dns.promises as unknown as { lookup: LookupAll }).lookup = patched;
