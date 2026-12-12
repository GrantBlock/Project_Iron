/* global fetch, URLSearchParams */
// T51: upload a TEST build of Collide to Cloudflare R2, folder windows/test/ only: the offline installer and the
// portable exe. It never writes latest.yml or anything else in windows/ (the live feed is Grant's call, `pnpm release`).
//
// Run `pnpm dist:offline` and `pnpm dist` first (the offline installer is kept aside before `pnpm dist` cleans release/;
// pass its path with --offline <file> if it is not in release/). `--list` only lists windows/ and changes nothing.
// Token as for release.mjs: NODE_USE_ENV_PROXY=1 CLOUDFLARE_API_TOKEN=proxy-injected node scripts/release-test.mjs
// Nothing secret is printed or written.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const BUCKET = "collide-releases";
const TEST = "windows/test/";
const API = "https://api.cloudflare.com/client/v4";
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error("Set CLOUDFLARE_API_TOKEN (in the cloud environment: CLOUDFLARE_API_TOKEN=proxy-injected).");
  process.exit(1);
}
const auth = { Authorization: `Bearer ${token}` };
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const version = pkg.version;
const feed = pkg.build.publish[0].url.replace(/\/windows$/, "");

async function account() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
  const r = await (await fetch(`${API}/accounts`, { headers: auth })).json();
  if (!r.success || r.result.length !== 1) throw new Error("Set CLOUDFLARE_ACCOUNT_ID: the token sees no account or more than one.");
  return r.result[0].id;
}

async function list(id, prefix) {
  const out = [];
  let cursor;
  do {
    const q = new URLSearchParams({ prefix, per_page: "1000", ...(cursor ? { cursor } : {}) });
    const r = await (await fetch(`${API}/accounts/${id}/r2/buckets/${BUCKET}/objects?${q}`, { headers: auth })).json();
    if (!r.success) throw new Error(`Listing ${prefix} failed: ${JSON.stringify(r.errors)}`);
    out.push(...r.result);
    cursor = r.result_info?.is_truncated ? r.result_info.cursor : undefined;
  } while (cursor);
  return out;
}

const id = await account();
if (args.includes("--list")) {
  for (const o of await list(id, "windows/")) console.log(`${o.key}\t${o.size}\t${o.etag}\t${o.last_modified}`);
  process.exit(0);
}

const files = [
  {
    from: opt("--offline") ?? join("release", `Collide-Setup-${version}-offline.exe`),
    as: `Collide-Setup-${version}-offline.exe`,
  },
  { from: join("release", `Collide-${version}-portable.exe`), as: `Collide-portable-${version}.exe` },
];
for (const f of files) {
  try {
    statSync(f.from);
  } catch {
    console.error(`Missing ${f.from}: run pnpm dist:offline and pnpm dist first (version ${version}).`);
    process.exit(1);
  }
}

for (const f of files) {
  const key = `${TEST}${f.as}`;
  if (!key.startsWith(TEST) || key.slice(TEST.length).includes("/")) throw new Error(`Refusing ${key}: test uploads go to ${TEST} only.`);
  const body = readFileSync(f.from);
  const headers = { ...auth, "Content-Type": "application/vnd.microsoft.portable-executable", "Cache-Control": "no-cache" };
  const res = await fetch(`${API}/accounts/${id}/r2/buckets/${BUCKET}/objects/${encodeURIComponent(key)}`, { method: "PUT", headers, body });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.success === false) throw new Error(`Upload of ${key} failed (${res.status}): ${JSON.stringify(out.errors ?? out)}`);
  console.log(`uploaded ${key} (${(body.length / 1048576).toFixed(1)} MB) → ${feed}/${key}`);
}
