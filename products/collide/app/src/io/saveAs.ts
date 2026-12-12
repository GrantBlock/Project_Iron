// T45 (Run 4, Grant 2026-11-19, scope 6.3 and 6.4): the header's Save as and the PDF tab's Copy page.
// Save as gives PNG, JPEG and PDF on every tab, and TXT and MD on Markdown tabs only (ISSUES 46). A picture's PDF
// is one page the picture's size; the PDF tab's own PDF is the smallest export (exportPdf.ts, ISSUES 43 stays open).
// No new dependency: JPEG through the canvas, PDF through pdf-lib (already used by the PDF export).
import { PDFDocument } from "pdf-lib";
import { dataUrlToBlob } from "./flatten";

export type SaveFormat = "png" | "jpeg" | "pdf" | "txt" | "md";

export const SAVE_FORMATS: Record<SaveFormat, { label: string; ext: string; mime: string }> = {
  png: { label: "PNG", ext: "png", mime: "image/png" },
  jpeg: { label: "JPEG", ext: "jpg", mime: "image/jpeg" },
  pdf: { label: "PDF", ext: "pdf", mime: "application/pdf" },
  txt: { label: "TXT", ext: "txt", mime: "text/plain" },
  md: { label: "MD", ext: "md", mime: "text/markdown" },
};

/** What Save as offers on a tab: TXT and MD only for Markdown. */
export function saveAsFormats(kind: string): SaveFormat[] {
  return kind === "markdown" ? ["png", "jpeg", "pdf", "txt", "md"] : ["png", "jpeg", "pdf"];
}

/** `<name>-markup.<ext>` for a picture or a PDF (as Export named it); the file's own name for its text. */
export function saveAsName(source: string, f: SaveFormat): string {
  const stem = source.replace(/\.[^./\\]+$/, "") || (f === "txt" || f === "md" ? "Untitled" : "image");
  const ext = SAVE_FORMATS[f].ext;
  // Grant 2026-12-12: the tab takes the name Save as chose, so a name that already ends in -markup keeps it once.
  return f === "txt" || f === "md" || /-markup$/i.test(stem) ? `${stem}.${ext}` : `${stem}-markup.${ext}`;
}

/** Screen pixels at 96 per inch to PDF points (72 per inch). */
const PT_PER_PX = 0.75;

/** A one-page PDF of a PNG, the page the picture's size. */
export async function pngToPdf(png: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const img = await doc.embedPng(new Uint8Array(png));
  const width = img.width * PT_PER_PX;
  const height = img.height * PT_PER_PX;
  doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  return doc.save();
}

/** A PNG data URL as JPEG bytes (browser canvas). JPEG has no transparency: clear parts take the canvas colour token. */
export async function pngToJpeg(dataUrl: string, quality = 0.92): Promise<Uint8Array> {
  const bmp = await createImageBitmap(dataUrlToBlob(dataUrl));
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const g = c.getContext("2d");
  if (!g) throw new Error("JPEG encoding failed: no canvas.");
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--bg-canvas").trim() || "Canvas";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0);
  const out = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", quality));
  if (!out) throw new Error("JPEG encoding failed");
  return new Uint8Array(await out.arrayBuffer());
}

/** Hand bytes to the browser's download. */
export function downloadFile(bytes: Uint8Array | string, name: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A picture (a PNG data URL) as PNG, JPEG or PDF bytes. */
export async function pictureBytes(dataUrl: string, f: "png" | "jpeg" | "pdf"): Promise<Uint8Array> {
  const png = new Uint8Array(await dataUrlToBlob(dataUrl).arrayBuffer());
  if (f === "png") return png;
  if (f === "jpeg") return pngToJpeg(dataUrl);
  return pngToPdf(png);
}

// ---------- Grant 2026-12-12: Save to Downloads, Save as names the tab, Copy puts the file on the clipboard ----------

/** A new file's name: `Untitled.md`, `Untitled 2.md`, ... (Shell's New file). */
export const isUntitled = (name: string): boolean => /^Untitled(?: \d+)?(?:\.[^.\\/]+)?$/i.test(name.trim());

/** Characters no file name can hold on Windows, macOS or Linux, and control characters. */
// eslint-disable-next-line no-control-regex
const NOT_IN_NAMES = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

/**
 * A file stem from a text: its first heading, else its first words (A: up to 8 words, 60 characters), with the
 * Markdown marks and the characters a file name cannot hold taken out. Empty when the text has no words.
 */
export function titleFromText(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const heading = lines.find((l) => /^#{1,6}\s+\S/.test(l));
  const first = heading ?? lines.find((l) => /[\p{L}\p{N}]/u.test(l)) ?? "";
  const plain = first
    .replace(/^#{1,6}\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // links and pictures: their words
    .replace(/^\s*(?:[-*+>]|\d+[.)])\s+/, "") // a list mark or a quote
    .replace(/[*_`~#=]+/g, "")
    .replace(NOT_IN_NAMES, " ");
  const words = plain.split(/\s+/).filter(Boolean).slice(0, 8);
  let out = words.join(" ");
  if (out.length > 60) out = out.slice(0, 60).replace(/\s+\S*$/, "") || out.slice(0, 60);
  return out.replace(/[. ]+$/, "").replace(/^[. ]+/, "");
}

/** The name a text file is saved under: an untitled file takes its first heading or first words; any other keeps its name. */
export function textFileName(name: string, text: string, ext = "md"): string {
  if (!isUntitled(name)) return name;
  const t = titleFromText(text);
  return t ? `${t}.${ext}` : name;
}

/** `C:\\Users\\a\\Downloads\\notes.md` → `notes.md`. */
export const baseOf = (p: string): string => p.split(/[\\/]/).pop() || p;

/** Where a file went: its name (the one on disk), and the words for the toast. */
export interface SavedFile {
  name: string;
  where: string;
}

const bridgeFiles = () => (typeof window === "undefined" ? undefined : window.collide?.downloads);

/** Save: straight into Downloads, no dialog (a browser downloads it, which lands there too). */
export async function saveToDownloads(data: Uint8Array | string, name: string, mime: string): Promise<SavedFile> {
  const files = bridgeFiles();
  if (files) {
    const p = await files.save(name, data);
    return { name: baseOf(p), where: `${baseOf(p)} · Downloads` };
  }
  downloadFile(data, name, mime);
  return { name, where: `${name} · downloaded` };
}

/** Save as: the save dialog, starting in Downloads at `name`. Null when cancelled. */
export async function saveWithDialog(data: Uint8Array | string, name: string, mime: string): Promise<SavedFile | null> {
  const files = bridgeFiles();
  if (files) {
    const p = await files.saveAs(name, data);
    return p ? { name: baseOf(p), where: p } : null;
  }
  // A browser has no save dialog of its own here: the file is downloaded under the suggested name.
  downloadFile(data, name, mime);
  return { name, where: `${name} · downloaded` };
}

/**
 * Copy on a Markdown or PDF tab: the file itself on the clipboard, ready to paste into a chat as an attachment.
 * A browser cannot put a file on the clipboard: a text file goes on as its text, anything else is refused.
 */
export async function copyFileToClipboard(data: Uint8Array | string, name: string): Promise<"file" | "text"> {
  const files = bridgeFiles();
  if (files) {
    await files.copyFile(name, data);
    return "file";
  }
  if (typeof data === "string" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(data);
    return "text";
  }
  throw new Error("Copying a file works in the Collide desktop app. Use Save and attach the file from Downloads.");
}

/**
 * Copy on a PDF tab (6.3, A, ISSUES 46): the page with the largest area in view; a tie goes to the upper page;
 * with no page in view, the nearest one. `pages` and `view` are tops and heights on one vertical axis.
 */
export function pageInView(pages: readonly { top: number; height: number }[], view: { top: number; height: number }): number {
  let best = 0;
  let bestArea = -1;
  let bestGap = Infinity;
  const v0 = view.top;
  const v1 = view.top + view.height;
  pages.forEach((p, i) => {
    const area = Math.max(0, Math.min(v1, p.top + p.height) - Math.max(v0, p.top));
    const gap = area > 0 ? 0 : Math.min(Math.abs(p.top - v1), Math.abs(p.top + p.height - v0));
    if (area > bestArea || (area === 0 && bestArea === 0 && gap < bestGap)) {
      best = i;
      bestArea = area;
      bestGap = gap;
    }
  });
  return best;
}
