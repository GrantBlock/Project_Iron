// S2, test only: the browser e2e's door for Collide tab files (e2e/s2-collide-tab.spec.ts). Loaded only by backend.ts in a dev
// build with ?fake and no window.shatter; never in a production or Electron build.
//   window.__shatterFake.collideFiles.put(clipId, name, base64)   the bytes of a clip's file (before clipAdded)
//                                     .read(file)                  base64 of a file's current bytes, or null
//                                     .writes()                    the file ids Save wrote, in order
// File ids are `fake/<clipId>/<name>`; a dropped file is `fake/dropped/<name>`. Open and Save apply main's rules
// (src/native/collide/files.ts): snip -> source.png (its saved .collide wins), Markdown -> its .md, file -> its .collide;
// Save writes saveTarget(file) after the same byte checks. The editors' own MarkupStore in this build is Collide's
// MemoryMarkupStore (CollideTab.tsx); Shatter never saves through it.
import { baseName, checkSaveBytes, fileKind, saveTarget } from "./files";
import type { CollideBackend, CollideOpened } from "./backend";

type Door = { put(clipId: string, name: string, base64: string): void; read(file: string): string | null; writes(): string[] };

const toB64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** One door per page: React's double effect in dev asks twice, and both answers must be the same files. */
const made = new WeakMap<Window, CollideBackend>();

export function createFakeCollide(win: Window): CollideBackend {
  const had = made.get(win);
  if (had) return had;
  const files = new Map<string, Uint8Array>();
  const written: string[] = [];
  const door: Door = {
    put: (clipId, name, base64) => void files.set(`fake/${clipId}/${name}`, fromB64(base64)),
    read: (file) => {
      const b = files.get(file);
      return b ? toB64(b) : null;
    },
    writes: () => [...written],
  };
  const w = win as unknown as { __shatterFake?: Record<string, unknown> };
  w.__shatterFake = { ...(w.__shatterFake ?? {}), collideFiles: door };

  const openFile = (file: string): CollideOpened => {
    let chosen = file;
    if (fileKind(file) === "png" && files.has(saveTarget(file)!.file)) chosen = saveTarget(file)!.file;
    const bytes = files.get(chosen);
    if (!bytes) throw new Error(`${baseName(chosen)} is not there any more. Open it again from the Clipboard list.`);
    const name = baseName(chosen);
    const format = fileKind(name);
    if (!format) throw new Error(`${name} is not a file a markup tab opens. Open a .collide, a .png snip or a .md file.`);
    const out: CollideOpened = { file: chosen, name, format, bytes: bytes.slice() };
    const json = files.get(chosen.replace(/[^/]+$/, "annotations.json"));
    if (format === "png" && name.toLowerCase() === "source.png" && json) out.annotations = new TextDecoder().decode(json);
    return out;
  };

  const backend: CollideBackend = {
    kind: "fake",
    async open(ref) {
      if ("clipId" in ref) {
        const names = [...files.keys()].filter((k) => k.startsWith(`fake/${ref.clipId}/`)).map(baseName);
        const name = names.find((n) => n.toLowerCase() === "source.png") ?? names.find((n) => fileKind(n) === "markdown") ?? names.find((n) => fileKind(n) === "collide");
        if (!name) throw new Error("That clip has no file a markup tab opens.");
        return openFile(`fake/${ref.clipId}/${name}`);
      }
      return openFile(ref.file);
    },
    async save(ref, bytes) {
      const target = saveTarget(ref.file);
      if (!target) throw new Error(`${baseName(ref.file)} is not a file a markup tab saves.`);
      files.set(target.file, checkSaveBytes(target.format, bytes, target.file).slice());
      written.push(target.file);
      return { file: target.file };
    },
    async dropped(file) {
      const id = `fake/dropped/${file.name}`;
      files.set(id, new Uint8Array(await file.arrayBuffer()));
      return id;
    },
  };
  made.set(win, backend);
  return backend;
}
