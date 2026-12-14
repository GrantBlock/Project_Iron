import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { FAKE_TOKEN, fakePost } from "./pair";
import { hoardState } from "../helpers";

// H7 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H7 test contract".

export const FAKE_PORT = Number(process.env.HOARD_FAKE_PORT ?? 4318);
/** The proxy origin of a port on the fake: `<port-id>.ports.localhost:<HOARD_FAKE_PORT>` (Chromium resolves *.localhost to loopback). */
export const portOrigin = (id: string) => `http://${id}.ports.localhost:${FAKE_PORT}`;
/** Allowed origins for Hoard's own traffic: the fake origin and `<id>.ports.localhost:<port>` only. */
export const isAllowedOrigin = (origin: string) =>
  origin === `http://localhost:${FAKE_PORT}` || new RegExp(`^http://[a-z0-9-]+\\.ports\\.localhost:${FAKE_PORT}$`).test(origin);

export type PortStatus = "up" | "down" | "unknown";
export type PortApp = "test" | "refuse";
export type AddPort = { id: string; label: string; project: string; nodeId?: string; status?: PortStatus; app?: PortApp; showOnPhones?: boolean };
export type PortLogEntry = { n: number; method: string; url: string; host: string; status: number | null; ws: boolean; headers: Record<string, string> };

/** A port registered as Shatter would: `POST /__fake/ports`; the fake appends `port.added`. Returns the MobilePort. */
export const addPort = (request: APIRequestContext, p: AddPort) => fakePost(request, "/__fake/ports", p);
export const setPortStatus = (request: APIRequestContext, id: string, status: PortStatus) => fakePost(request, "/__fake/ports/status", { id, status });
export const removePort = (request: APIRequestContext, id: string) => fakePost(request, "/__fake/ports/remove", { id });
/** Requests that reached any port origin (any `*.ports.localhost` Host), in order. */
export async function portLog(request: APIRequestContext): Promise<PortLogEntry[]> {
  const res = await request.get("/__fake/port-log");
  expect(res.status(), "fake control GET /__fake/port-log (H7 contract)").toBe(200);
  return (await res.json()).requests;
}

export const portsOf = async (page: Page): Promise<{ id: string; status: string }[]> => ((await hoardState(page)).ports ?? []) as { id: string; status: string }[];
export const portView = async (page: Page) => (await hoardState(page)).portView as null | { id: string; status: string };
export const PORT_RGB = async (page: Page, testid: string) =>
  page.getByTestId(testid).evaluate((el) => getComputedStyle(el).backgroundColor);
export const rgb = (c: string): [number, number, number] => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number) as [number, number, number];
export { FAKE_TOKEN };
