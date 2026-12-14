import { deflateSync } from "node:zlib";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { hoardState, tid } from "../helpers";
import { FAKE_TOKEN, fakePost } from "./pair";

// H6 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H6 test contract".
// Nothing here depends on H5 (Jolt uploads): photos are generated PNGs attached through `composer-photo-input`.

export type FragItemSeed = { id?: string; kind: "message" | "answer" | "note" | "capture"; body: string; fromDevice?: string; createdAt?: string; attachments?: { id: string; name: string; mime: string; size: number }[] };
export type FragSessionSeed = { id: string; title: string; updatedAt?: string; summary?: string; items?: FragItemSeed[] };
export type ApiItem = { id: string; sessionId: string; kind: string; body: string; fromDevice: string; attachments: { id: string; name: string; mime: string; size: number }[]; createdAt: string };

export const PHONE_LABEL = "[phone-1]"; // what the fake stamps as `fromDevice` on phone notes and messages
export const PC_LABEL = "[pc-1]";

/** Replace the fake's sessions and items. Sessions are listed newest `updatedAt` first by the fake. */
export const setSessions = (request: APIRequestContext, sessions: FragSessionSeed[]) => fakePost(request, "/__fake/frag/sessions", { sessions });
/** Configure the fake's answer streamer for every following Ask (until reset). `delayMs` is between deltas. */
export const setAnswer = (request: APIRequestContext, cfg: { text?: string; chunkSize?: number; delayMs?: number }) => fakePost(request, "/__fake/frag/answer", cfg);
/** A note added from a PC: stored, `frag.note.added` and `frag.session.updated` broadcast. */
export const pcNote = (request: APIRequestContext, n: { sessionId: string; body: string; fromDevice?: string }): Promise<{ id: string }> => fakePost(request, "/__fake/frag/note", { fromDevice: PC_LABEL, ...n });

const auth = { authorization: `Bearer ${FAKE_TOKEN}` };
/** The fake's thread for a session, read the way a PC would (GET /frag/sessions/{id}). */
export async function fakeThread(request: APIRequestContext, id: string): Promise<{ session: { id: string; title: string; updatedAt: string }; items: ApiItem[] }> {
  const res = await request.get(`/api/v1/frag/sessions/${id}`, { headers: auth });
  expect(res.status(), `GET /frag/sessions/${id}`).toBe(200);
  return res.json();
}
export async function fakeUpload(request: APIRequestContext, id: string): Promise<{ id: string; complete: boolean; size: number }> {
  const res = await request.get(`/__fake/uploads/${id}`);
  expect(res.status(), `fake upload ${id}`).toBe(200);
  return res.json();
}
/** Applied writes of one kind ("note" | "message" | "upload-complete" ...) from GET /__fake/effects. */
export async function effects(request: APIRequestContext, kind: string): Promise<{ kind: string; id: string; idempotencyKey: string; body?: string }[]> {
  const all = (await (await request.get("/__fake/effects")).json()).changes as { kind: string; id: string; idempotencyKey: string; body?: string }[];
  return all.filter((e) => e.kind === kind);
}

export const sessionRow = (page: Page, id: string) => page.locator(`[data-testid="frag-session-row"][data-session-id="${id}"]`);
export const items = (page: Page, kind?: string) => (kind ? page.locator(`[data-testid="frag-item"][data-kind="${kind}"]`) : tid(page, "frag-item"));
export const fragState = async (page: Page) => (await hoardState(page)).frag as { sessionId: string | null; mode: "ask" | "note"; streaming: boolean };

/** Open the Frag tab on its list. */
export async function openFragList(page: Page) {
  await tid(page, "tab-frag").click();
  await expect(tid(page, "frag-session-list")).toBeVisible();
}
/** Frag tab, then open a session's thread. */
export async function openSession(page: Page, id: string) {
  await openFragList(page);
  await sessionRow(page, id).click();
  await expect(tid(page, "frag-thread")).toBeVisible();
  await expect.poll(async () => (await fragState(page)).sessionId).toBe(id);
}

// ---- generated photos (valid PNGs, no external files) ----
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** A solid-colour RGB PNG `w` x `h`. Different colours give different bytes. */
export function png(w: number, h: number, [r, g, b]: [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
export const photo = (name: string, colour: [number, number, number]) => ({ name, mimeType: "image/png", buffer: png(48, 32, colour) });
export const PHOTO_A = () => photo("h6-guard-a.png", [200, 40, 40]);
export const PHOTO_B = () => photo("h6-guard-b.png", [40, 80, 200]);
