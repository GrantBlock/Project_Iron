import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { hoardState, openApp } from "../helpers";

// H3 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H3 test contract".
// `openPaired(page)` is what H1/H2 specs use to get a paired app (Home, status Online) through the real S0 flow.

export const FAKE_TOKEN = "hoard-fake-token-0001";
export const PHONE_NAME = "[phone-9]";
export type FakeConnection = "online" | "relayed" | "no-tailnet" | "server-down" | "ca-untrusted";
export type Minted = { code: string; payload: string; expiresAt: string };

type Hooked = { __hoard?: { state?: () => Record<string, unknown>; checkConnection?: () => Promise<void> } };

/** POST a JSON body to a /__fake control; fails loudly if the control does not exist yet. */
export async function fakePost(request: APIRequestContext, path: string, body: unknown = {}) {
  const res = await request.post(path, { data: body });
  expect(res.status(), `fake control POST ${path} (H3 contract)`).toBe(200);
  return res.json();
}
export const resetFake = (request: APIRequestContext) => fakePost(request, "/__fake/reset");
export const mintCode = (request: APIRequestContext, opts: { ttlS?: number; code?: string } = {}): Promise<Minted> =>
  fakePost(request, "/__fake/pairing-code", opts);
export const setConnection = (request: APIRequestContext, state: FakeConnection) => fakePost(request, "/__fake/connection", { state });
export const revokeOnFake = (request: APIRequestContext) => fakePost(request, "/__fake/revoke");
export async function fakeLog(request: APIRequestContext): Promise<{ method: string; url: string; status: number | null; headers: Record<string, string> }[]> {
  return (await (await request.get("/__fake/log")).json()).requests;
}

/** Re-run the connection check now (the test hook `__hoard.checkConnection()`), resolving when `connection` is updated. */
export async function checkConnection(page: Page) {
  await page.evaluate(() => (window as unknown as Hooked).__hoard!.checkConnection!());
}

const stepState = (page: Page, n: number) => page.getByTestId(`pair-step-${n}`).getAttribute("data-state");

/**
 * Drive S0 with a typed payload. Adaptive: at each turn it acts on the step whose row is `current`, so a Coder who
 * merges or auto-advances steps still passes while the count stays <= 6. Counts every click and every fill.
 * Stops when S0 is gone and Home is shown (`paired`), or when the app stalls (throws).
 */
export async function pairViaUi(page: Page, payload: string, name = PHONE_NAME): Promise<{ steps: number }> {
  let steps = 0;
  const primary = page.getByTestId("pair-primary");
  for (let turn = 0; turn < 12; turn++) {
    if ((await hoardState(page)).paired === true) break;
    let current = 0;
    for (let n = 1; n <= 4; n++) if ((await stepState(page, n)) === "current") current = n;
    if (current === 0) {
      await page.waitForTimeout(100);
      continue;
    }
    if (current === 3) {
      await page.getByTestId("pair-code-input").fill(payload);
      steps++;
    }
    if (current === 4) {
      await page.getByTestId("pair-name-input").fill(name);
      steps++;
    }
    await primary.click();
    steps++;
    // let the step settle: either it moved on, or the app is paired
    await expect.poll(async () => `${await stepState(page, current)}|${(await hoardState(page)).paired}`).not.toBe(`current|false`);
  }
  await expect.poll(async () => (await hoardState(page)).paired).toBe(true);
  return { steps };
}

/** Fresh fake state, a fresh code, the app opened and paired. Lands on Home with the status dot Online. */
export async function openPaired(page: Page, opts: { name?: string; path?: string; reset?: boolean } = {}) {
  const request = page.request;
  // reset: false keeps fake data a spec set up before pairing (its beforeEach resets) — Planner, ISSUES 16.
  if (opts.reset !== false) await resetFake(request);
  const minted = await mintCode(request);
  await openApp(page, opts.path);
  await expect(page.getByTestId("screen-pair")).toBeVisible();
  const { steps } = await pairViaUi(page, minted.payload, opts.name);
  await expect(page.getByTestId("screen-home")).toBeVisible();
  await expect.poll(async () => (await hoardState(page)).connection).toBe("online");
  return { steps, ...minted };
}

/** Everything in every IndexedDB database of the page: { db: { store: [{ key, text }] } } (values JSON-stringified; byte arrays as "bytes:<n>"). */
export async function idbDump(page: Page): Promise<Record<string, Record<string, { key: string; text: string }[]>>> {
  return page.evaluate(async () => {
    const out: Record<string, Record<string, { key: string; text: string }[]>> = {};
    const dbs = (await indexedDB.databases()).map((d) => d.name).filter((n): n is string => !!n);
    for (const name of dbs) {
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      out[name] = {};
      for (const store of Array.from(db.objectStoreNames)) {
        const tx = db.transaction(store, "readonly");
        const os = tx.objectStore(store);
        const keys = await new Promise<IDBValidKey[]>((res) => { const r = os.getAllKeys(); r.onsuccess = () => res(r.result); });
        const vals = await new Promise<unknown[]>((res) => { const r = os.getAll(); r.onsuccess = () => res(r.result); });
        out[name][store] = keys.map((k, i) => ({
          key: String(k),
          text: JSON.stringify(vals[i], (_k, v) => (v instanceof Uint8Array || v instanceof ArrayBuffer ? `bytes:${(v as Uint8Array).byteLength}` : v)) ?? "",
        }));
      }
      db.close();
    }
    return out;
  });
}
/** Write an arbitrary entry into `hoard`/`kv` so a wipe has something to remove (cache and outbox stand-in). */
export async function idbSeed(page: Page, key: string, value: unknown) {
  await page.evaluate(
    ([k, v]) =>
      new Promise<void>((res, rej) => {
        const r = indexedDB.open("hoard");
        r.onsuccess = () => {
          const tx = r.result.transaction("kv", "readwrite");
          tx.objectStore("kv").put(v, k as string);
          tx.oncomplete = () => { r.result.close(); res(); };
          tx.onerror = () => rej(tx.error);
        };
        r.onerror = () => rej(r.error);
      }),
    [key, value] as [string, unknown],
  );
}
export const kvEntries = async (page: Page) => (await idbDump(page)).hoard?.kv ?? [];
