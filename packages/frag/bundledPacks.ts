// T5 (T8a: moved to packages/frag): the packs for the renderer, bundled at build time from products/frag/packs/ (A: the page cannot read the folder).
// They go through loadPacks, so a broken pack is skipped here too (console.warn).
import { loadPacks, type Pack } from "./packs";

const files = import.meta.glob("../../products/frag/packs/*/{pack.json,icon.svg}", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const ROOT = "../../products/frag/packs";

/** The files under ROOT as a read-only PackFs. */
function globFs() {
  const rel = (p: string) => p.slice(ROOT.length + 1);
  const byRel = new Map(Object.entries(files).map(([k, v]) => [rel(k), v]));
  return {
    readDir: () => [...new Set([...byRel.keys()].map((k) => k.split("/")[0]))].sort(),
    readFile: (p: string) => {
      const v = byRel.get(rel(p));
      if (v === undefined) throw new Error(`${p} is missing`);
      return v;
    },
  };
}

const loaded = loadPacks(globFs(), ROOT);
for (const w of loaded.warnings) console.warn(w);

export const bundledPacks: Pack[] = loaded.packs;
