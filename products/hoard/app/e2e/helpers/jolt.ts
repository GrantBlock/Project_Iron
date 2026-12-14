import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { hoardState, tid } from "../helpers";
import { fakePost } from "./pair";

// H5 shared helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H5 test contract".

export const sha256Hex = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");
export const PROJECTS = "/Shared/Hoard/Projects";
export const SECRET = "sk-live-H5SECRET-4417";
export const EVIL_MD = [
  "# Evil title",
  "",
  '<img src="x" onerror="window.__pwned=1">',
  "",
  "<script>window.__pwned=2</script>",
  "",
  "[click](javascript:window.__pwned=3)",
  "",
  "Plain **bold** text.",
  "",
].join("\n");
export const NOTES_MD = "# Site notes\n\nSome **bold** words and a list:\n\n- first item\n- second item\n";
export const PLAIN_TXT = "line one of the text file\n<b>not bold</b>\n";
export const PDF_BYTES = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF\n",
);

/** A small valid PNG (8x8, flat gold), built here so no fixture file is needed. */
export function makePng(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(8, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 8 }, () => [0x9a, 0x74, 0x20]).flat())]);
  const raw = Buffer.concat(Array.from({ length: 8 }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// ---- JPEG with EXIF (orientation, make, date) and a GPS IFD (little-endian TIFF) ----
export const EXIF_MAKE = "TestCam";
export const EXIF_DATE = "2026:12:13 18:05:00";
export const EXIF_ORIENTATION = 6;
export const GPS_MARK = "GPSMARK-37.77";

function buildExifApp1(): Buffer {
  const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const entry = (tag: number, type: number, count: number, val: Buffer) => Buffer.concat([u16(tag), u16(type), u32(count), val.length === 4 ? val : Buffer.concat([val, Buffer.alloc(4 - val.length)])]);
  const make = Buffer.from(EXIF_MAKE + "\0"); // 8
  const date = Buffer.from(EXIF_DATE + "\0"); // 20
  const lat = Buffer.alloc(24); // 37/1 46/1 29/1
  [[37, 1], [46, 1], [29, 1]].forEach(([n, d], i) => { lat.writeUInt32LE(n, i * 8); lat.writeUInt32LE(d, i * 8 + 4); });
  const proc = Buffer.concat([Buffer.from("ASCII\0\0\0"), Buffer.from(GPS_MARK)]); // 8 + 13 = 21
  const IFD0 = 8, EXIF = IFD0 + 2 + 4 * 12 + 4, GPS = EXIF + 2 + 12 + 4, DATA = GPS + 2 + 3 * 12 + 4;
  const oMake = DATA, oDate = oMake + make.length, oLat = oDate + date.length, oProc = oLat + lat.length;
  const ifd0 = Buffer.concat([u16(4), entry(0x010f, 2, make.length, u32(oMake)), entry(0x0112, 3, 1, Buffer.concat([u16(EXIF_ORIENTATION), u16(0)])), entry(0x8769, 4, 1, u32(EXIF)), entry(0x8825, 4, 1, u32(GPS)), u32(0)]);
  const exif = Buffer.concat([u16(1), entry(0x9003, 2, date.length, u32(oDate)), u32(0)]);
  const gps = Buffer.concat([u16(3), entry(0x0001, 2, 2, Buffer.from("N\0")), entry(0x0002, 5, 3, u32(oLat)), entry(0x001b, 7, proc.length, u32(oProc)), u32(0)]);
  const tiff = Buffer.concat([Buffer.from("II*\0"), u32(IFD0), ifd0, exif, gps, make, date, lat, proc]);
  const body = Buffer.concat([Buffer.from("Exif\0\0"), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(body.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), len, body]);
}

/** Real JPEG from the browser's canvas, with an Exif APP1 spliced in (and `padBytes` of COM segments, to reach several upload parts). */
export async function makeGpsJpeg(page: Page, padBytes = 0): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 16;
    c.height = 16;
    const g = c.getContext("2d")!;
    g.fillStyle = "#9a7420";
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = "#ececed";
    g.fillRect(4, 4, 8, 8);
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  });
  const base = Buffer.from(b64, "base64");
  let at = 2; // after SOI
  if (base[2] === 0xff && base[3] === 0xe0) at = 4 + base.readUInt16BE(4); // after JFIF APP0
  const pads: Buffer[] = [];
  for (let left = padBytes; left > 0; ) {
    const n = Math.min(60000, left);
    const h = Buffer.alloc(4);
    h[0] = 0xff;
    h[1] = 0xfe;
    h.writeUInt16BE(n + 2, 2);
    pads.push(h, Buffer.alloc(n, 0x20));
    left -= n;
  }
  return Buffer.concat([base.subarray(0, at), buildExifApp1(), ...pads, base.subarray(at)]);
}

export type ExifInfo = { isJpeg: boolean; hasExif: boolean; ifd0Tags: number[]; hasGpsPointer: boolean; orientation: number | null; make: string | null; date: string | null; tail: Buffer };

/** Minimal reader for the file above's layout (also works on any TIFF-in-APP1 JPEG). `tail` = bytes from the first SOS marker. */
export function readExif(jpeg: Buffer): ExifInfo {
  const out: ExifInfo = { isJpeg: jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg.at(-2) === 0xff && jpeg.at(-1) === 0xd9, hasExif: false, ifd0Tags: [], hasGpsPointer: false, orientation: null, make: null, date: null, tail: Buffer.alloc(0) };
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff) {
    const marker = jpeg[p + 1];
    if (marker === 0xda) { out.tail = jpeg.subarray(p); break; }
    const len = jpeg.readUInt16BE(p + 2);
    if (marker === 0xe1 && jpeg.subarray(p + 4, p + 10).toString("latin1") === "Exif\0\0") {
      out.hasExif = true;
      const t = jpeg.subarray(p + 10, p + 2 + len);
      const le = t.toString("latin1", 0, 2) === "II";
      const r16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
      const r32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
      const ascii = (e: number) => { const n = r32(e + 4), o = n > 4 ? r32(e + 8) : e + 8; return t.toString("latin1", o, o + n).replace(/\0.*$/, ""); };
      const ifd = (o: number) => Array.from({ length: r16(o) }, (_, i) => o + 2 + i * 12);
      let exifPtr = 0;
      for (const e of ifd(r32(4))) {
        const tag = r16(e);
        out.ifd0Tags.push(tag);
        if (tag === 0x8825) out.hasGpsPointer = true;
        if (tag === 0x0112) out.orientation = r16(e + 8);
        if (tag === 0x010f) out.make = ascii(e);
        if (tag === 0x8769) exifPtr = r32(e + 8);
      }
      if (exifPtr) for (const e of ifd(exifPtr)) if (r16(e) === 0x9003) out.date = ascii(e);
    }
    p += 2 + len;
  }
  return out;
}

// ---- fake controls (H5 contract) ----
export type FakeFile = { id: string; path: string; name: string; kind: string; mime: string; size: number; sha256: string | null };
export const putFile = (r: APIRequestContext, path: string, mime: string, data: Buffer | string) =>
  fakePost(r, "/__fake/files", typeof data === "string" ? { path, mime, text: data } : { path, mime, base64: data.toString("base64") });
export const putArchive = (r: APIRequestContext, path: string, mime: string, entries: { name: string; mime: string; text?: string; base64?: string }[]) =>
  fakePost(r, "/__fake/archive", { path, mime, entries });
export async function fakeFiles(r: APIRequestContext): Promise<FakeFile[]> {
  const res = await r.get("/__fake/files");
  expect(res.status(), "GET /__fake/files (H5 contract)").toBe(200);
  return (await res.json()).files;
}
export async function fakeFileBytes(r: APIRequestContext, id: string): Promise<Buffer> {
  const res = await r.get(`/__fake/files/${id}`);
  expect(res.status(), "GET /__fake/files/:id (H5 contract)").toBe(200);
  return Buffer.from((await res.json()).base64, "base64");
}
export type FakeClip = { text: string; pinned?: boolean; masked?: boolean; sourcePC: string; sourceApp: string; createdAt?: string };
export const setClips = (r: APIRequestContext, clips: FakeClip[]) => fakePost(r, "/__fake/clips", { replace: true, clips });

/** The standard H5 tree, after `openPaired`. Folder `/Shared/Hoard/Projects` holds one of each kind. */
export async function seedJolt(r: APIRequestContext) {
  await putFile(r, `${PROJECTS}/site-photo.png`, "image/png", makePng());
  await putFile(r, `${PROJECTS}/spec.pdf`, "application/pdf", PDF_BYTES);
  await putFile(r, `${PROJECTS}/notes.md`, "text/markdown", NOTES_MD);
  await putFile(r, `${PROJECTS}/evil.md`, "text/markdown", EVIL_MD);
  await putFile(r, `${PROJECTS}/plain.txt`, "text/plain", PLAIN_TXT);
  await putFile(r, "/Shared/Hoard/Photos/older.txt", "text/plain", "old\n");
  await putArchive(r, `${PROJECTS}/bundle.jolt`, "application/vnd.netting.jolt+zip", [
    { name: "inside.md", mime: "text/markdown", text: "# Inside the jolt\n" },
    { name: "inside.png", mime: "image/png", base64: makePng().toString("base64") },
  ]);
  await putArchive(r, `${PROJECTS}/archive.zip`, "application/zip", [{ name: "readme.txt", mime: "text/plain", text: "zip entry text\n" }]);
}

// ---- UI helpers ----
export const row = (page: Page, name: string) => page.locator(`[data-testid="file-row"][data-name="${name}"]`);
export async function openJolt(page: Page) {
  await tid(page, "tab-jolt").click();
  await expect(tid(page, "screen-jolt")).toBeVisible();
  await expect.poll(async () => (await hoardState(page)).tab).toBe("jolt");
}
/** Tap down a path of folder names from where the list currently is. */
export async function openFolders(page: Page, names: string[]) {
  for (const n of names) await row(page, n).click();
}
export async function joltState(page: Page) {
  return (await hoardState(page)).jolt as { path: string; segment: string; uploads: { id: string; state: string; progress: number }[] };
}
export const monthsNow = (page: Page) =>
  page.evaluate(() => {
    const d = new Date();
    const p = (n: number) => String(n + 1).padStart(2, "0");
    return [`${d.getFullYear()}-${p(d.getMonth())}`, `${d.getUTCFullYear()}-${p(d.getUTCMonth())}`];
  });

// ---- H8 helpers (Lydia). Selectors and fake controls: TEST-CONTRACT.md, "H8 test contract". ----
export type FakeFileFull = FakeFile & { etag: string; modifiedBy: string };
export const fakeFilesFull = async (r: APIRequestContext) => (await fakeFiles(r)) as FakeFileFull[];
export async function fakeFileByPath(r: APIRequestContext, path: string): Promise<FakeFileFull> {
  const f = (await fakeFilesFull(r)).find((x) => x.path === path);
  expect(f, `fake file ${path}`).toBeTruthy();
  return f!;
}
export const fakeText = async (r: APIRequestContext, id: string) => (await fakeFileBytes(r, id)).toString("utf8");
/** A PC changes a file (same id, new etag, `file.changed` emitted). H8 fake control `POST /__fake/file-edit`. */
export const pcEdit = (r: APIRequestContext, path: string, text: string): Promise<{ id: string; etag: string }> =>
  fakePost(r, "/__fake/file-edit", { path, text });
/** Names of the files (not folders) directly in a folder, per the fake. */
export async function namesIn(r: APIRequestContext, folder: string) {
  return (await fakeFilesFull(r)).filter((f) => f.kind !== "folder" && f.path === `${folder}/${f.name}`).map((f) => f.name).sort();
}
/** Every PUT /jolt/files/<id> the fake saw, with its If-Match (weak prefix and quotes stripped) and status. */
export async function putsFor(r: APIRequestContext, id: string) {
  const res = await r.get("/__fake/log");
  const reqs = (await res.json()).requests as { method: string; url: string; status: number | null; headers: Record<string, string> }[];
  return reqs
    .filter((q) => q.method === "PUT" && new RegExp(`/jolt/files/${id}(\\?|$)`).test(q.url))
    .map((q) => ({ status: q.status, ifMatch: (q.headers["if-match"] ?? "").replace(/^W\//, "").replace(/"/g, "") }));
}
export const NOTES_PATH = `${PROJECTS}/notes.md`;
/** Open `notes.md` (or another file in Projects) in the editor from the Files list. */
export async function openEditor(page: Page, name = "notes.md") {
  await openFolders(page, ["Hoard", "Projects"]);
  await row(page, name).click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  await tid(page, "preview-edit").click();
  await expect(tid(page, "screen-md-editor")).toBeVisible();
  await expect(tid(page, "md-editor")).toBeVisible();
}
export const select = (page: Page, start: number, end = start) =>
  tid(page, "md-editor").evaluate((el, [s, e]) => { const t = el as HTMLTextAreaElement; t.focus(); t.setSelectionRange(s, e); }, [start, end]);

// ---- H9 (Lydia): send a clip. Selectors: TEST-CONTRACT.md, "H9 test contract". ----
export const CLIP_LIMIT = 64 * 1024; // (A) 64 KB of text
export type PostedClip = { id: string; type: string; origin: string; sourcePC: string; createdAt: string; pinned: boolean; masked: boolean; preview: string };
/** The fake's clip list as the server holds it (newest first), read with the fake token. */
export async function fakeClipList(r: APIRequestContext): Promise<PostedClip[]> {
  const res = await r.get("/api/v1/jolt/clips?scope=shared", { headers: { authorization: "Bearer hoard-fake-token-0001" } });
  expect(res.status(), "GET /api/v1/jolt/clips on the fake").toBe(200);
  const j = await res.json();
  return (Array.isArray(j) ? j : j.items) as PostedClip[];
}
export async function fakeClipPosts(r: APIRequestContext): Promise<{ headers: Record<string, string> }[]> {
  const log = (await (await r.get("/__fake/log")).json()).requests as { method: string; url: string; status: number | null; headers: Record<string, string> }[];
  return log.filter((l) => l.method === "POST" && /\/api\/v1\/jolt\/clips(\?|$)/.test(l.url));
}
export async function openCompose(page: Page) {
  await tid(page, "jolt-segment-clipboard").click();
  await tid(page, "clip-send-open").click();
  await expect(tid(page, "clip-input")).toBeVisible();
}
