// SPDX-License-Identifier: AGPL-3.0-only
import { expect, type Locator, type Page, type Request } from "@playwright/test";
import { agentClips, uniq } from "./fakes-control";
import { openApp } from "./t3-helpers";

// T6 (Lydia): helpers of the Clipboard-panel specs (browser build and Electron). They use only the roles, names and test ids of
// test/T6-CONTRACT.md and the fake Agent (`agentClips` in e2e/fakes-control.ts). Synthetic data only; the repo is public, so the
// secret-shaped value is built from fragments at run time and never appears as one literal.

/** A valid 1x1 PNG (synthetic image bytes for image clips). */
export const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
export const PNG_BYTES = new Uint8Array(Buffer.from(PNG_B64, "base64"));

/** A made-up secret that looks like a token to the eye and to a filter, assembled at run time (never one literal in the repo). */
export function synthSecret(): string {
  return ["s", "k", "-", "T6SYNTH", "-", "q".repeat(12), "Z".repeat(12), "7".repeat(8)].join("");
}

export interface ClipSeed {
  id?: string;
  deviceId?: string;
  sourceApp?: string;
  /** Minutes ago (default 0 = now). */
  ageMin?: number;
  /** Exact capture time, overriding ageMin. */
  capturedAt?: string;
  type?: "text" | "markdown" | "image" | "file" | "snip";
  content?: string;
  preview?: string;
  filter?: { status: "clean" | "masked" | "blocked"; reason?: string; rule?: string };
}

/** A Clip for the fake Agent. Clean text/markdown carry `content` and a `preview` of its first 200 characters; images carry a blobRef. */
export function mkClip(o: ClipSeed = {}): Record<string, unknown> & { id: string; capturedAt: string } {
  const id = o.id ?? uniq("clip");
  const status = o.filter?.status ?? "clean";
  const type = o.type ?? "text";
  const isText = type === "text" || type === "markdown";
  const content = status === "clean" && isText ? (o.content ?? "synthetic clip text") : undefined;
  const capturedAt = o.capturedAt ?? new Date(Date.now() - (o.ageMin ?? 0) * 60_000).toISOString();
  return {
    id,
    deviceId: o.deviceId ?? "dev-1",
    sourceApp: o.sourceApp ?? "other-app",
    capturedAt,
    type,
    ...(content !== undefined ? { content } : {}),
    ...(status === "clean" && !isText ? { blobRef: `blob-${id}` } : {}),
    preview: o.preview ?? (status === "clean" ? (content ?? "").slice(0, 200) : ""),
    size: content !== undefined ? Buffer.byteLength(content) : PNG_BYTES.length,
    sha256: "0".repeat(64),
    filter: o.filter ?? { status: "clean" },
  } as Record<string, unknown> & { id: string; capturedAt: string };
}

/** A masked secret-pattern stub (text). */
export const maskedStub = (o: ClipSeed = {}) => mkClip({ ...o, type: o.type ?? "text", filter: { status: "masked", reason: "secret-pattern", rule: "synthetic-rule" } });
/** A blocked stub with one of the four reasons. */
export const blockedStub = (reason: "os-private" | "app-denylist" | "size-limit", o: ClipSeed = {}) => mkClip({ ...o, type: o.type ?? "text", filter: { status: "blocked", reason } });

/** Capture through the fake Agent (so the page sees `clip.captured`); image clips get the PNG as their blob. Throws if the fake refuses. */
export async function seed(...clips: ReturnType<typeof mkClip>[]): Promise<void> {
  for (const clip of clips) {
    const wantsBlob = clip.blobRef !== undefined;
    const r = await agentClips.capture(clip, wantsBlob ? PNG_BYTES : undefined);
    if (!r.ok) throw new Error(`fake Agent refused ${String(clip.id)}: ${r.error}`);
  }
}

/** Start every test from an empty history. */
export const resetClips = (): Promise<void> => agentClips.clear();

/**
 * Replaces navigator.clipboard.writeText and .write by recorders (the real OS clipboard is not touched, so no permission or focus
 * is needed). The contract: in the browser build Copy must go through exactly these two calls (T6-CONTRACT.md section 3).
 * `window.__t6writes` = [{ kind: "text", text } | { kind: "image", mime, base64 }].
 */
const RECORDER = `(() => {
  const writes = [];
  window.__t6writes = writes;
  const c = navigator.clipboard;
  if (!c) return;
  Object.defineProperty(c, "writeText", { configurable: true, value: async (t) => { writes.push({ kind: "text", text: String(t) }); } });
  Object.defineProperty(c, "write", { configurable: true, value: async (items) => {
    for (const item of items) for (const type of item.types) {
      const buf = new Uint8Array(await (await item.getType(type)).arrayBuffer());
      let s = ""; for (const b of buf) s += String.fromCharCode(b);
      writes.push({ kind: type.startsWith("image/") ? "image" : "other", mime: type, base64: btoa(s) });
    }
  } });
})();`;

export interface Write {
  kind: "text" | "image" | "other";
  text?: string;
  mime?: string;
  base64?: string;
}
export const clipboardWrites = (page: Page): Promise<Write[]> => page.evaluate(() => (window as unknown as { __t6writes?: Write[] }).__t6writes ?? []);

/** Load the app on the fake Agent with the clipboard recorder installed, and wait until connected. */
export async function openPanel(page: Page): Promise<void> {
  await page.addInitScript(RECORDER);
  await openApp(page);
}

// ---- the panel ----
export const panel = (page: Page): Locator => page.getByTestId("col-clipboard");
export const clipRows = (page: Page): Locator => panel(page).getByTestId("clip-row");
export const clipRow = (page: Page, id: string): Locator => panel(page).locator(`[data-testid="clip-row"][data-clip-id="${id}"]`);
export const rowIds = (page: Page): Promise<string[]> => clipRows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-clip-id") ?? ""));
export const sectionHeader = (page: Page, which: "pinned" | "recent"): Locator => panel(page).locator(`[data-testid="clip-section"][data-section="${which}"]`);
export const typeButton = (page: Page, name: "All" | "Text" | "Images" | "Code"): Locator => panel(page).getByTestId("clip-filters").getByRole("button", { name, exact: true });
export const deviceFilter = (page: Page): Locator => panel(page).getByRole("combobox", { name: "Filter by PC", exact: true });
export const appFilter = (page: Page): Locator => panel(page).getByRole("combobox", { name: "App", exact: true });
export const syncSwitch = (page: Page): Locator => panel(page).getByRole("button", { name: "Sync clipboard across devices", exact: true });
export const clearButton = (page: Page): Locator => panel(page).getByRole("button", { name: "Clear", exact: true });

export interface ClipsState {
  count: number;
  filter: string;
}
export const clipsState = (page: Page): Promise<ClipsState> => page.evaluate(() => (window as unknown as { __jolt: { state(): { clips: ClipsState } } }).__jolt.state().clips);

/** Click a row (outside its buttons) so that its actions show; does nothing when it is selected already. */
export async function selectClip(page: Page, id: string): Promise<Locator> {
  const row = clipRow(page, id);
  await expect(row).toBeVisible();
  if ((await row.getAttribute("aria-selected")) !== "true") await row.getByTestId("clip-meta").click();
  await expect(row).toHaveAttribute("aria-selected", "true");
  return row;
}

/** Select the row and click one of its action buttons by name. */
export async function act(page: Page, id: string, name: "Copy" | "Pin" | "Save to Shared" | "Delete"): Promise<void> {
  const row = await selectClip(page, id);
  await row.getByRole("button", { name, exact: true }).click();
}

export const toast = (page: Page, text: RegExp): Locator => page.getByRole("status").filter({ hasText: text });

// ---- what crosses the wire ----
export interface Seen {
  method: string;
  url: string;
}
/** Every request the page makes from now on. */
export function watchRequests(page: Page): { all: Seen[]; writes(): Seen[] } {
  const all: Seen[] = [];
  page.on("request", (r: Request) => all.push({ method: r.method(), url: r.url() }));
  return { all, writes: () => all.filter((r) => !["GET", "HEAD", "OPTIONS"].includes(r.method)) };
}

/** Every JSON body the page receives from the Agent's /v1/clips* (not blobs, not the event stream). */
export function watchClipResponses(page: Page): { bodies(): Promise<unknown[]> } {
  const pending: Promise<unknown>[] = [];
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (!/^\/v1\/clips(\/[^/]+)?$/.test(url.pathname)) return;
    if (!(res.headers()["content-type"] ?? "").includes("json")) return;
    pending.push(res.json().catch(() => null));
  });
  return { bodies: async () => (await Promise.all(pending)).filter((b) => b !== null) };
}

/** Clip objects found in the bodies (a list answer, a single clip, or an event). */
export function clipsIn(bodies: unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.id === "string" && typeof o.filter === "object") out.push(o);
      else Object.values(o).forEach(visit);
    }
  };
  bodies.forEach(visit);
  return out;
}

/** What must never be on a masked or blocked clip that reaches the page: content, a blob reference, or any preview text. */
export function leaks(clips: Record<string, unknown>[]): string[] {
  const bad: string[] = [];
  for (const c of clips) {
    const status = (c.filter as { status?: string }).status;
    if (status === "clean") continue;
    if ("content" in c) bad.push(`${String(c.id)} has content`);
    if ("blobRef" in c) bad.push(`${String(c.id)} has blobRef`);
    if (typeof c.preview === "string" && c.preview !== "") bad.push(`${String(c.id)} has preview text`);
  }
  return bad;
}

/** The whole text and markup of the page (not only what is visible), to look for text that must not be there. */
export const wholePage = (page: Page): Promise<string> => page.evaluate(() => document.documentElement.outerHTML + "\n" + document.body.innerText);
