// S2 (D34): a Collide tab in the viewing area of the session in front: Collide's own editor for one document, mounted from
// Collide's source read only (the `@collide/*` alias), under Collide's own header (WsHead) whose Save is Shatter's save.
// Collide has no exported one-document editor and keeps its open/save glue (Shell.tsx openCollideBytes / saveCollide)
// private, so the ~40 lines of glue below repeat it over Collide's exported pieces (ISSUES row S2 for Collide's next run).
//   - prepareCollide: the opened bytes -> an editor session (decodeCollide; a PNG with its annotations.json through
//     Collide's parseAnnotations; a .md as text). A bad file throws Collide's own MarkupError (cause and fix).
//   - Save: snip -> collidePackage -> encodeCollide; Markdown package -> collideContent -> encodeCollide; a .md -> its text.
//     The bytes go to the backend (main checks the path and writes them as they are).
//   - DOM: collide-tab (header slot + editor) and collide-area (the editor, Frag's capture element, data-frag-capture).
// Window-level behaviour that Collide's editors bring when mounted (not at import): their keydown listeners. Their Ctrl+S
// would save through Collide's own store and Downloads; a capture-phase listener here takes Ctrl+S first (Shatter's save).
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createSnipSession, defaultPen, loadImage, loadPictures, SnipEditor, type Pen, type SnipEditorApi, type SnipSession } from "@collide/editor/EditorShell";
import { createMdSession, defaultMdPen, MarkdownEditor, type MdEditorApi, type MdSession } from "@collide/markdown/MarkdownEditor";
import { WsHead } from "@collide/shell/parts";
import { dataUrlBytes, decodeCollide, encodeCollide, OPEN_FAILED, pictureDataUrl, picturePath } from "@collide/io/collideFile";
import { isPng, MarkupError, MemoryMarkupStore, parseAnnotations, type MarkupStore } from "@collide/io/markupStore";
import { baseName, saveTarget } from "./files";
import type { CollideBackend, CollideOpened } from "./backend";
import "./collideTab.css";

/** An opened file as an editor session (kept by the shell, so unsaved edits survive switching session tabs). */
export type PreparedCollide =
  | { kind: "snip"; session: SnipSession; title: string }
  | { kind: "markdown"; session: MdSession; title: string; mdFile: string; pictures: Map<string, Uint8Array> };

/** What the hook reads of the tab in front (reference/HOOK.md, S2). */
export interface CollideLive {
  dirty: boolean;
  shapes: number;
  text: string | null;
}

/** The toast's text for a failure: Collide's title and its cause-and-fix message. */
export function collideErrorText(e: unknown): string {
  if (e instanceof MarkupError) return `${e.title}: ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}

const stemOf = (name: string) => name.replace(/\.[^./\\]+$/, "") || name;
const pngUrl = (b: Uint8Array) => URL.createObjectURL(new Blob([b as BlobPart], { type: "image/png" }));

async function snipOf(source: Uint8Array, title: string, opened?: Parameters<typeof createSnipSession>[2], fromPackage = false): Promise<PreparedCollide> {
  const img = await loadImage(pngUrl(source), title).catch(() => {
    throw new MarkupError(OPEN_FAILED, `${title} cannot be read as a picture. Save it again, or open another file.`);
  });
  if (opened && (img.width !== opened.doc.source.width || img.height !== opened.doc.source.height) && fromPackage) {
    throw new MarkupError(OPEN_FAILED, `sources/source.png is ${img.width}×${img.height} but manifest.json says ${opened.doc.source.width}×${opened.doc.source.height}. Save it again, or open another file.`);
  }
  const session = createSnipSession(img, Promise.resolve(source), opened);
  return { kind: "snip", session, title };
}

/** The opened bytes as an editor session. Throws Collide's MarkupError for a file it cannot open. */
export async function prepareCollide(file: CollideOpened): Promise<PreparedCollide> {
  if (file.format === "markdown") {
    const text = new TextDecoder().decode(file.bytes);
    return { kind: "markdown", title: file.name, mdFile: file.name, pictures: new Map(), session: createMdSession({ name: file.name, path: file.file, zipId: "shatter", zipName: file.name, file: `shatter/${file.name}`, text }) };
  }
  if (file.format === "png") {
    if (!isPng(file.bytes)) throw new MarkupError("Could not open markup", `${file.name} is not a PNG picture. Open the snip's source.png, or another file.`);
    const doc = file.annotations !== undefined ? parseAnnotations(file.annotations) : null;
    return snipOf(file.bytes, stemOf(file.name), doc ? { doc, folder: null } : undefined);
  }
  const pkg = decodeCollide(file.bytes);
  if (pkg.kind === "snip") return snipOf(pkg.source, pkg.title, { doc: pkg.doc, folder: null, pictures: await loadPictures(pkg.images) }, true);
  if (pkg.kind === "markdown") {
    const session = createMdSession({ name: pkg.file, path: file.file, zipId: "shatter", zipName: file.name, file: `shatter/${pkg.file}`, text: pkg.text, shapes: pkg.shapes });
    return { kind: "markdown", title: pkg.title, mdFile: pkg.file, pictures: new Map(pkg.pictures.map((p) => [p.path, p.bytes])), session };
  }
  throw new MarkupError(OPEN_FAILED, `${file.name} holds a PDF, which this tab does not open yet. Open a snip or a Markdown file.`);
}

// One pen per editor type for every Collide tab (as Collide keeps one), and the editors' store (never used to save here).
let pens: { snip: Pen; md: Pen } | null = null;
let memoryStore: MarkupStore | null = null;
const penSet = () => (pens ??= { snip: defaultPen(), md: defaultMdPen() });
const store = () => (memoryStore ??= new MemoryMarkupStore(false));

export interface CollideTabProps {
  sessionId: string;
  file: CollideOpened;
  prepared: PreparedCollide;
  backend: CollideBackend;
  /** Saved: what was written (a PNG snip: the .collide beside it). */
  onSaved(file: string): void;
  onError(e: unknown): void;
  /** A success message (Copy). */
  onNotice?(text: string): void;
  /** Collide's Close in its header: close the view. */
  onClose?(): void;
  /** The hook's view of the tab (read when the hook is read). */
  liveRef?: MutableRefObject<(() => CollideLive) | null>;
  /** Changes with the theme, so the canvas repaints in the theme's colours. */
  themeKey?: string;
}

export function CollideTab({ sessionId, file, prepared, backend, onSaved, onError, onNotice, onClose, liveRef, themeKey = "" }: CollideTabProps) {
  const [headEl, setHeadEl] = useState<HTMLDivElement | null>(null);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const [, setTick] = useState(0);
  const [full, setFull] = useState(false);
  const [hideTools, setHideTools] = useState(false);
  const snipApi = useRef<SnipEditorApi | null>(null);
  const mdApi = useRef<MdEditorApi | null>(null);
  const live = useRef({ file, sessionId, backend, onSaved, onError, onNotice });
  live.current = { file, sessionId, backend, onSaved, onError, onNotice };
  const busy = useRef(false);

  const onDirty = useCallback((d: boolean) => {
    dirtyRef.current = d;
    setDirtyState(d);
  }, []);

  useEffect(() => {
    if (!liveRef) return;
    const read = (): CollideLive => {
      const doc = prepared.session.history.present.doc;
      return { dirty: dirtyRef.current, shapes: doc?.shapes.length ?? 0, text: prepared.kind === "markdown" ? prepared.session.text : null };
    };
    liveRef.current = read;
    return () => {
      if (liveRef.current === read) liveRef.current = null;
    };
  }, [liveRef, prepared]);

  const save = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const { file: f, sessionId: sid, backend: b } = live.current;
    try {
      const target = saveTarget(f.file);
      if (!target) throw new Error(`${f.name} is not a file this tab saves.`);
      let bytes: Uint8Array;
      let done: () => void;
      if (prepared.kind === "snip") {
        const api = snipApi.current;
        if (!api) throw new Error("The editor is not ready yet. Save again.");
        const doc = prepared.session.history.present.doc;
        bytes = encodeCollide(await api.collidePackage(prepared.title));
        done = () => void (prepared.session.baseDoc = doc);
      } else {
        const api = mdApi.current;
        if (!api) throw new Error("The editor is not ready yet. Save again.");
        if (target.format === "markdown") bytes = new TextEncoder().encode(prepared.session.text);
        else {
          const c = await api.collideContent();
          const pictures = [...prepared.pictures].flatMap(([path, data]) => (picturePath(path) === path ? [{ path, bytes: data }] : []));
          bytes = encodeCollide({ kind: "markdown", title: prepared.title, file: prepared.mdFile, text: c.text, shapes: c.shapes, pictures, preview: c.preview });
        }
        done = () => api.markSaved();
      }
      const r = await b.save({ sessionId: sid, file: f.file }, bytes);
      done();
      setTick((n) => n + 1); // the editor computes "unsaved" again (Collide's onDirty)
      live.current.onSaved(r.file);
    } catch (e) {
      live.current.onError(new Error(collideErrorText(e)));
    } finally {
      busy.current = false;
    }
  }, [prepared]);

  // Ctrl+S is Shatter's save while a Collide tab is in front (before Collide's own window listener sees it).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void save();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [save]);

  const notify = useCallback((n: { tone: "error" | "success"; title: string; description: string } | null) => {
    if (!n) return;
    if (n.tone === "error") live.current.onError(new Error(n.description ? `${n.title}: ${n.description}` : n.title));
    else live.current.onNotice?.(n.description ? `${n.title} · ${n.description}` : n.title);
  }, []);
  const close = onClose ?? (() => undefined);
  const head = (kind: "snip" | "markdown", h: { onCopy?: () => void; extra?: ReactNode; tail?: ReactNode }) =>
    headEl
      ? createPortal(<WsHead kind={kind} name={file.name} path={file.file} dirty={dirty} onSave={() => void save()} canSave onClose={close} onMenu={() => undefined} onCopy={h.onCopy} extra={h.extra} tail={h.tail} />, headEl)
      : null;

  let editor = null;
  if (headEl && prepared.kind === "snip") {
    editor = (
      <SnipEditor
        session={prepared.session}
        pen={penSet().snip}
        store={store}
        apiRef={snipApi}
        notify={notify}
        onDirty={onDirty}
        onSaved={() => undefined}
        name={baseName(file.name)}
        onRename={() => undefined}
        themeKey={themeKey}
        head={(h) => head("snip", h)}
      />
    );
  } else if (headEl && prepared.kind === "markdown") {
    const pictures = prepared.pictures;
    editor = (
      <MarkdownEditor
        session={prepared.session}
        pen={penSet().md}
        apiRef={mdApi}
        resolve={(link) => {
          const p = picturePath(link);
          const b = p ? pictures.get(p) : undefined;
          return p && b ? pictureDataUrl(p, b) : null;
        }}
        addPicture={(url, name) => {
          const path = `images/${name}`;
          const b = dataUrlBytes(url);
          if (b) pictures.set(path, b);
          return path;
        }}
        pictureNames={() => new Set([...pictures.keys()].filter((p) => p.startsWith("images/")).map((p) => p.slice("images/".length)))}
        onDirty={onDirty}
        onSave={() => undefined}
        onRename={() => undefined}
        full={full}
        onFull={() => setFull((x) => !x)}
        hideTools={hideTools}
        onHideTools={() => setHideTools((x) => !x)}
        hint={(text) => live.current.onNotice?.(text)}
        notify={notify}
        themeKey={themeKey}
        head={(h) => head("markdown", h)}
      />
    );
  }

  return (
    <section className="collidetab" data-testid="collide-tab" aria-label={file.name}>
      <div className="collidehead" ref={setHeadEl} />
      <div className="collidearea" data-testid="collide-area" data-frag-capture="collide">
        {editor}
      </div>
    </section>
  );
}

export default CollideTab;
