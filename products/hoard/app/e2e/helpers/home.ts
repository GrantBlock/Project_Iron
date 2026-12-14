import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { hoardState } from "../helpers";
import { fakePost } from "./pair";

// H4 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H4 test contract".

export type NodeChange = {
  id: string;
  name?: string;
  os?: string;
  online?: boolean;
  path?: "direct" | "relayed";
  lastSeen?: string | null;
  apps?: { app: string; running: boolean; version: string }[];
};
export type ChipState = "online" | "offline" | "relayed";

/** Upsert a node on the fake and broadcast `node.status` to open streams. */
export const setNode = (request: APIRequestContext, change: NodeChange) => fakePost(request, "/__fake/node", change);
/** Add files under /Shared; `modifiedAt` (ISO) defaults to "newer than every file so far". */
export const addRecent = (request: APIRequestContext, files: { name: string; modifiedAt?: string; mime?: string; size?: number }[]) =>
  fakePost(request, "/__fake/recent", { files });
/** Patch the health slice (`version`, `diskFreeBytes`, ...) through the existing /__fake/state. */
export const patchHealth = (request: APIRequestContext, health: Record<string, unknown>) => fakePost(request, "/__fake/state", { health });

export const chip = (page: Page, id: string) => page.getByTestId(`computer-chip-${id}`);
export const chipState = (page: Page, id: string) => chip(page, id).getAttribute("data-state");

/** Poll until the chip has `state`; returns the milliseconds it took, starting now. */
export async function waitChip(page: Page, id: string, state: ChipState, timeout = 5000): Promise<number> {
  const t0 = Date.now();
  await expect(chip(page, id), `chip ${id} -> ${state} within ${timeout} ms`).toHaveAttribute("data-state", state, { timeout });
  return Date.now() - t0;
}

export type StateNode = { id: string; online: boolean; path: string };
export async function stateNodes(page: Page): Promise<StateNode[]> {
  const nodes = (await hoardState(page)).nodes as StateNode[] | undefined;
  return [...(nodes ?? [])].sort((a, b) => a.id.localeCompare(b.id));
}

export const dotColour = (page: Page, id: string) =>
  chip(page, id).getByTestId("computer-dot").evaluate((el) => {
    const cs = getComputedStyle(el);
    return `${cs.backgroundColor}|${cs.color}`;
  });
