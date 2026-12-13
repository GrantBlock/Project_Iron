// SPDX-License-Identifier: AGPL-3.0-only
import { expect, type Locator, type Page } from "@playwright/test";
import { PNG_BYTES } from "./t6-helpers";

// T8 (Lydia): helpers of the Picker specs (browser build and Electron). Only the test ids, roles and names of
// test/T8-CONTRACT.md section 4, and the fake Agent's Jolt-facing HTTP surface (section 3). Synthetic data only.
export { PNG_BYTES };

export type J = Record<string, unknown>;

/** One JSON call to the fake Agent. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function agentCall(base: string, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, any> }> {
  const res = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = JSON.parse(text);
  } catch {
    json = text as never;
  }
  return { status: res.status, json };
}

/** Live mode (the Agent queues requests for Jolt, writes, logs), auto registration, empty queue and log. Call at the start of a test. */
export async function liveMode(base: string, registration: "auto" | "prompt" = "auto"): Promise<void> {
  expect((await agentCall(base, "PUT", "/v1/jolt/test/mode", { jolt: "live", registration })).status).toBe(200);
  expect((await agentCall(base, "POST", "/v1/jolt/test/reset", {})).status).toBe(200);
}
/** Back to the T2 behaviour, so later specs see the stubs. */
export async function stubMode(base: string): Promise<void> {
  await agentCall(base, "POST", "/v1/jolt/test/reset", {});
  await agentCall(base, "PUT", "/v1/jolt/test/mode", { jolt: "stub", registration: "auto" });
}
export const pendingRequests = async (base: string): Promise<{ requestId: string }[]> => (await agentCall(base, "GET", "/v1/jolt/requests")).json.requests;
export const callLog = async (base: string): Promise<{ app: string; action: string; itemId?: string; outcome?: string }[]> => (await agentCall(base, "GET", "/v1/jolt/log")).json.entries;

/** The picker page address of the browser build. */
export const pickerPath = (agentUrl: string, requestId: string): string => `/?agent=${encodeURIComponent(agentUrl)}&picker=${encodeURIComponent(requestId)}`;

// ---- the Picker's DOM (test/T8-CONTRACT.md section 4) ----
export const picker = (p: Page): Locator => p.getByTestId("picker");
export const pickerTitle = (p: Page): Locator => p.getByTestId("picker-title");
export const tabs = (p: Page): Locator => p.getByTestId("picker-sources").getByRole("button");
export const tab = (p: Page, name: string): Locator => p.getByTestId("picker-sources").getByRole("button", { name, exact: true });
export const cards = (p: Page): Locator => p.getByTestId("picker-card");
export const cardNamed = (p: Page, name: string): Locator => cards(p).filter({ has: p.getByTestId("picker-card-name").getByText(name, { exact: true }) });
export const selectBtn = (p: Page): Locator => p.getByTestId("picker-select");
export const cancelBtn = (p: Page): Locator => p.getByTestId("picker-cancel");
export const tabNames = async (p: Page): Promise<string[]> => (await tabs(p).allTextContents()).map((t) => t.trim());
export const cardNames = async (p: Page): Promise<string[]> => (await p.getByTestId("picker-card-name").allTextContents()).map((t) => t.trim());

let clickProbes = 0;
/** Counts the user's real clicks in the page from now on (isTrusted mouse clicks, a double-click counts as two). The count lives in this
 *  Node process (exposeFunction), so it can be read after the page has closed itself. Read it with `.count()`. */
export async function countClicks(p: Page): Promise<{ count: () => number }> {
  let n = 0;
  const name = `__t8click${clickProbes++}`;
  await p.exposeFunction(name, () => void n++);
  await p.evaluate((fn) => {
    document.addEventListener("click", (e) => {
      if (e.isTrusted) (window as unknown as Record<string, () => void>)[fn]!();
    }, true);
  }, name);
  return { count: () => n };
}

/** Wait until the host call settles (or fail after `ms`). */
export async function settled<T>(result: Promise<T>, ms = 8000): Promise<T> {
  return await Promise.race([result, new Promise<never>((_, no) => setTimeout(() => no(new Error(`the host call did not settle within ${ms} ms`)), ms))]);
}
