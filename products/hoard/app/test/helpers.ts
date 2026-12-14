import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Repo-root design files (read only): design/app-icons/Hoard/... */
export const designFile = (...p: string[]) =>
  fileURLToPath(new globalThis.URL(`../../../../design/app-icons/Hoard/${p.join("/")}`, import.meta.url));
export const appFile = (...p: string[]) => fileURLToPath(new globalThis.URL(`../${p.join("/")}`, import.meta.url));
export const netFontFile = (name: string) =>
  fileURLToPath(new globalThis.URL(`../../../netting/desktop/apps/hoard/assets/${name}`, import.meta.url));

/** Every `d` attribute of every <path> in an SVG source string, in order. */
export const pathDs = (svg: string): string[] => [...svg.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);
export const MARK_SVG = readFileSync(designFile("black-on-transparent", "hoard-icon-512.svg"), "utf8");
export const MARK_PATHS = pathDs(MARK_SVG);
