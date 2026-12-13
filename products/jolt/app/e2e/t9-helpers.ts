// SPDX-License-Identifier: AGPL-3.0-only
import { expect, type Locator, type Page } from "@playwright/test";

// T9 (Lydia): helpers of the Settings specs (browser build and Electron). They use only the roles, names and test ids of
// test/T9-CONTRACT.md and the fake Agent's HTTP API. Synthetic data only; key-shaped values are built from fragments at run time.

export const MIB = 1024 * 1024;
export const CARDS = ["Netting", "Device", "Clipboard", "Appearance", "About"] as const;
export const SECTIONS = ["netting", "device", "clipboard", "appearance", "about"] as const;
export const CODE_RE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

export const settingsView = (page: Page): Locator => page.getByTestId("settings");
export const card = (page: Page, section: (typeof SECTIONS)[number]): Locator => page.locator(`[data-testid="settings-card"][data-section="${section}"]`);
export const field = (page: Page, id: string): Locator => page.getByTestId(id);

/** Open the Settings view from the title bar (the page must be loaded and hooked). */
export async function openSettings(page: Page): Promise<void> {
  await page.getByTestId("open-settings").click();
  await expect(settingsView(page)).toBeVisible();
}

export async function hooked(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
}

/** Fill a field (replacing what is there). */
export async function fill(page: Page, id: string, value: string): Promise<void> {
  const el = field(page, id);
  await el.click();
  await el.fill(value);
}

export async function save(page: Page): Promise<void> {
  await page.getByTestId("settings-save").click();
}

export async function saveOk(page: Page): Promise<void> {
  await save(page);
  await expect(page.getByTestId("settings-status")).toHaveText(/^\s*Saved\s*$/);
}

/** The Agent's own state, over HTTP (the fakes answer without a token). */
export function agentApi(base: string) {
  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;
  return {
    clipLimits: async () => (await json(await fetch(`${base}/v1/settings/clips`))) as { historyMax: number; maxBytes: number },
    putClipLimits: (body: unknown) => fetch(`${base}/v1/settings/clips`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    resetClipLimits: () => fetch(`${base}/v1/settings/clips`, { method: "DELETE" }),
    filter: async () => (await json(await fetch(`${base}/v1/settings/filter`))) as { denylist: string[]; extraPatterns: string[] },
    putFilter: (body: unknown) => fetch(`${base}/v1/settings/filter`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    status: async () => (await json(await fetch(`${base}/v1/status`))) as { enrolled?: boolean; coreAddress?: string; coreReachable: boolean },
    enrolCode: async () => (await json(await fetch(`${base}/v1/enrol/code`))) as { code: string; expiresAt: string },
    setEnrolled: (enrolled: boolean) => fetch(`${base}/v1/enrol/test/enrolled`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enrolled }) }),
    clips: async () => ((await json(await fetch(`${base}/v1/clips`))) as { clips: { id: string }[] }).clips,
    register: async (app: string) => ((await json(await fetch(`${base}/v1/apps/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app }) }))) as { token: string }).token,
  };
}

/** Key-shaped made-up values, assembled at run time (never one literal in this public repo). */
export function synthKeys(): { github: string; aws: string; pem: string; long: string } {
  return {
    github: ["g", "hp_", "T9synth", "A1b2C3d4E5f6G7h8I9j0K1l2M3"].join(""),
    aws: ["AK", "IA", "T9SYNTHETIC", "0123"].join("").slice(0, 20),
    pem: ["-".repeat(5), "BEGIN ", "PRIVATE KEY", "-".repeat(5)].join(""),
    long: ["T9", "x".repeat(10), "Q7", "m".repeat(12), "Z9", "k".repeat(10)].join(""),
  };
}

/** Anything in `text` that looks like a key, token or enrolment code: a 32+ run of key characters, a key block, a known prefix. */
export function secretShapes(text: string): string[] {
  const hits: string[] = [];
  const add = (re: RegExp) => hits.push(...(text.match(re) ?? []));
  add(/[A-Za-z0-9+/_=-]{32,}/g);
  add(/-{5}BEGIN [A-Z ]*KEY-{5}/g);
  add(/\bgh[pos]_[A-Za-z0-9]{20,}/g);
  add(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g);
  add(/\bsk-[A-Za-z0-9_-]{20,}/g);
  add(/\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/g);
  return hits;
}
