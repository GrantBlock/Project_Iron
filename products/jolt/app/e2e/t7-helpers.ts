// SPDX-License-Identifier: AGPL-3.0-only
import { expect, type Locator, type Page, type Request } from "@playwright/test";
import { AGENT_URL, CORE_URL, uniq } from "./fakes-control";
import { PNG_BYTES, clipRow, mkClip, panel, selectClip } from "./t6-helpers";

// T7 (Lydia): helpers of the pin and peer-pull specs (browser build and Electron). Roles, names and test ids of test/T7-CONTRACT.md;
// the fake core's pin API (exists since T2) and the test hooks of T7-CONTRACT.md section 4 that the Coder adds to fakeCore.ts.
// Synthetic data only; the repo is public.

export interface CorePin {
  id: string;
  clipId: string;
  type: string;
  content?: string;
  blobRef?: string;
  sourceDevice: string;
  sourceApp: string;
  pinnedBy: string;
  pinnedAt: string;
  label?: string;
}

/** A client of a fake core's pins and of its T7 test hooks at `base` (the browser e2e's fixed core, or the Electron app's own). */
export function pinClient(base: string) {
  const json = async (method: string, path: string, body?: unknown): Promise<Response> =>
    fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const made = new Set<string>();
  const c = {
    async list(): Promise<CorePin[]> {
      const res = await json("GET", "/v1/pins");
      if (!res.ok) throw new Error(`core pins: ${res.status}`);
      return ((await res.json()) as { pins: CorePin[] }).pins;
    },
    /** POST /v1/pins as another PC would. Returns the status and the pin when it was made. */
    async add(clip: unknown, o: { pinnedBy?: string; label?: string; blob?: Uint8Array } = {}): Promise<{ status: number; pin?: CorePin }> {
      const res = await json("POST", "/v1/pins", {
        clip,
        pinnedBy: o.pinnedBy ?? "dev-1",
        ...(o.label !== undefined ? { label: o.label } : {}),
        ...(o.blob ? { blobBase64: Buffer.from(o.blob).toString("base64") } : {}),
      });
      if (!res.ok) return { status: res.status };
      const pin = (await res.json()) as CorePin;
      made.add(pin.id);
      return { status: res.status, pin };
    },
    async remove(id: string): Promise<number> {
      return (await json("DELETE", `/v1/pins/${encodeURIComponent(id)}`)).status;
    },
    async blob(id: string): Promise<Uint8Array> {
      const res = await json("GET", `/v1/pins/${encodeURIComponent(id)}/blob`);
      if (!res.ok) throw new Error(`pin blob ${id}: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    /** Remove every pin (the seed pin too: the e2e starts from none, T7-CONTRACT.md section 8). */
    async clear(): Promise<void> {
      for (const p of await c.list()) await c.remove(p.id);
    },
    /** T7 hook: POST /v1/test/peer-clips {clip}. The clip is another PC's clip (clean or masked) the core knows. */
    async addPeer(clip: unknown): Promise<number> {
      const res = await json("POST", "/v1/test/peer-clips", { clip });
      const id = (clip as { id: string }).id;
      if (res.ok) peers.add(id);
      return res.status;
    },
    async removePeer(id: string): Promise<number> {
      peers.delete(id);
      return (await json("DELETE", `/v1/test/peer-clips/${encodeURIComponent(id)}`)).status;
    },
    /** GET /v1/peer/clips?device=: the status and the answer. */
    async peerClips(device: string): Promise<{ status: number; body?: { device: string; clips: Record<string, unknown>[]; stale?: boolean; lastSeen?: string } }> {
      const res = await json("GET", `/v1/peer/clips?device=${encodeURIComponent(device)}`);
      return { status: res.status, body: res.ok ? ((await res.json()) as never) : undefined };
    },
    async pull(deviceId: string, clipId: string): Promise<number> {
      return (await json("POST", "/v1/peer/pull", { deviceId, clipId })).status;
    },
    /** Remove what this client made (pins and hook peer clips). */
    async cleanup(): Promise<void> {
      for (const id of [...made]) await c.remove(id);
      made.clear();
      for (const id of [...peers]) await c.removePeer(id);
    },
  };
  const peers = new Set<string>();
  return c;
}

export const corePins = pinClient(CORE_URL);

/** A clean text clip of another PC (pc-2 = dev-2, pc-3 = dev-3) with a unique marker in its content. */
export function peerClip(o: { id?: string; deviceId?: "dev-2" | "dev-3"; marker?: string; type?: "text" | "markdown"; sourceApp?: string; ageMin?: number } = {}) {
  const marker = o.marker ?? uniq("PEERBODY");
  const clip = mkClip({
    id: o.id ?? uniq("peer"),
    deviceId: o.deviceId ?? "dev-2",
    sourceApp: o.sourceApp ?? "claude-code",
    type: o.type ?? "text",
    ageMin: o.ageMin ?? 3,
    content: `${marker} body of another PC's clip`,
  });
  return { clip, marker, id: clip.id };
}

// ---- the panel (extra ids) ----
export const pinnedRows = (page: Page): Locator => panel(page).locator('[data-testid="clip-row"][data-section="pinned"]');
export const pinnedRow = (page: Page, clipId: string): Locator => panel(page).locator(`[data-testid="clip-row"][data-section="pinned"][data-clip-id="${clipId}"]`);
export const peerRow = (page: Page, clipId: string): Locator => panel(page).locator(`[data-testid="peer-row"][data-clip-id="${clipId}"]`);
export const peerRows = (page: Page): Locator => panel(page).getByTestId("peer-row");
export const peersHeader = (page: Page): Locator => panel(page).locator('[data-testid="clip-section"][data-section="peers"]');
export const pinLabelInput = (row: Locator): Locator => row.getByTestId("clip-pin-label");
export const opacityOf = (l: Locator): Promise<number> => l.evaluate((el) => Number(getComputedStyle(el).opacity));

export interface PinsState {
  pinned: string[];
  peers: { clipId: string; deviceId: string; pulled: boolean }[];
}
export const pinsState = (page: Page): Promise<PinsState> => page.evaluate(() => (window as unknown as { __jolt: { state(): { pins: PinsState } } }).__jolt.state().pins);

/** Select a recent row, optionally type a label, and click Pin. */
export async function pinClip(page: Page, clipId: string, label?: string): Promise<void> {
  const row = await selectClip(page, clipId);
  if (label !== undefined) await pinLabelInput(row).fill(label);
  await row.getByRole("button", { name: "Pin", exact: true }).click();
}
/** Select a pinned row and click Unpin. */
export async function unpinClip(page: Page, clipId: string): Promise<void> {
  const row = await selectClip(page, clipId);
  await row.getByRole("button", { name: "Unpin", exact: true }).click();
}

/** Everything the page receives over HTTP except event streams: for "this text never reached the page". */
export function watchBodies(page: Page): { texts(): Promise<string[]>; requests: { method: string; url: string; body: string | null }[] } {
  const pending: Promise<string>[] = [];
  const requests: { method: string; url: string; body: string | null }[] = [];
  page.on("request", (r: Request) => requests.push({ method: r.method(), url: r.url(), body: r.postData() }));
  page.on("response", (res) => {
    if ((res.headers()["content-type"] ?? "").includes("text/event-stream")) return;
    pending.push(res.text().catch(() => ""));
  });
  return { texts: () => Promise.all(pending), requests };
}

/** A synthetic secret-shaped marker built from fragments at run time (never one literal in the repo). */
export function synthMarker(): string {
  return ["PEER", "-", uniq("m").toUpperCase(), "-", "z".repeat(10)].join("");
}

export { AGENT_URL, CORE_URL, PNG_BYTES, clipRow, expect };
