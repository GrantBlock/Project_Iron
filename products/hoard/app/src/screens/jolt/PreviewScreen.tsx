// S2a File preview (H5): image, PDF (the browser's own viewer in a frame where it has one, else Open / Download; no
// pdf.js), Markdown (rendered, raw HTML shown as text), text (textContent). Download, Share out (navigator.share with
// the file when present, else Download). On .md: Edit opens S2b (H8). On images: the "Open in Collide" note.
// The file is read with the bearer token through the client (LRU body cache); the page only sees blob: URLs.
import { useEffect, useMemo, useState } from "react";
import type { FileEntry } from "@hoard/netting-api";
import { Icon } from "../../components/Icon";
import { blobType, confirmedView, fileBytes, PREVIEW_MAX_BYTES, sniffImage, viewKind, type ViewKind } from "../../jolt/files";
import { Markdown } from "../../jolt/markdown";
import { hasDraft } from "../../jolt/mdEdit";
import { closePreview, openEditor } from "../../jolt/store";
import { startTalk, useTalkAvailable } from "../../talk/store";

type Loaded = { bytes: Uint8Array; url: string; blob: Blob; view: ViewKind };

function save(name: string, url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Chromium, Safari and Firefox say whether they can show PDFs inline; headless and many phones cannot. */
const canShowPdf = () => (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled === true;

export function PreviewScreen({ file }: { file: FileEntry }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const named = viewKind(file);
  const [draft, setDraft] = useState(false);
  const talk = useTalkAvailable(); // AI rule: removed with no host (H12)
  useEffect(() => {
    let live = true;
    if (named === "markdown") void hasDraft(file.id).then((d) => live && setDraft(d));
    return () => {
      live = false;
    };
  }, [file.id, named]);
  // Nothing is read for a file with no preview, or a big one: Download and Share read it when asked (review r1).
  const preview = named !== "none" && file.size <= PREVIEW_MAX_BYTES;
  const kind: ViewKind = loaded ? loaded.view : preview ? named : "none";

  const loader = useMemo(() => {
    let p: Promise<Loaded> | null = null;
    const get = () =>
      (p ??= fileBytes(file).then((bytes) => {
        const view = confirmedView(file, bytes);
        // The blob's type: the sniffed image type, application/pdf for a real PDF, else plain text or bytes.
        const type = view === "image" ? sniffImage(bytes)! : view === "pdf" ? "application/pdf" : named === "markdown" || named === "text" ? "text/plain" : "application/octet-stream";
        const blob = new Blob([bytes as unknown as BlobPart], { type });
        return { bytes, blob, url: URL.createObjectURL(blob), view };
      }));
    /** Revoke the blob URL, if one was made. */
    const drop = () => void p?.then((l) => URL.revokeObjectURL(l.url)).catch(() => undefined);
    return { get, drop };
  }, [file, named]);
  const load = loader.get;

  useEffect(() => {
    let live = true;
    if (preview) {
      load().then(
        (l) => live && setLoaded(l),
        () => live && setError(true),
      );
    }
    return () => {
      live = false;
      loader.drop();
    };
  }, [load, loader, preview]);

  const shareType = named === "markdown" ? "text/markdown" : blobType(file);
  const text = useMemo(() => (loaded && (kind === "markdown" || kind === "text") ? new TextDecoder().decode(loaded.bytes) : ""), [loaded, kind]);

  const fetchBytes = async () => {
    try {
      const l = await load();
      setLoaded((cur) => cur ?? (preview ? l : cur));
      return l;
    } catch {
      setNote("Netting did not answer, so the file could not be read.");
      return null;
    }
  };
  const download = async () => {
    const l = await fetchBytes();
    if (l) save(file.name, l.url);
  };
  const share = async () => {
    const l = await fetchBytes();
    if (!l) return;
    const f = new File([l.blob], file.name, { type: shareType });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (typeof nav.share === "function" && (typeof nav.canShare !== "function" || nav.canShare({ files: [f] }))) {
      try {
        await nav.share({ files: [f], title: file.name });
        return;
      } catch (e) {
        if ((e as { name?: string })?.name === "AbortError") return;
        setNote("Sharing didn't work here, so the file was downloaded instead.");
      }
    }
    save(file.name, l.url);
  };

  return (
    <section className="screen preview" data-testid="screen-preview" aria-labelledby="preview-title">
      <div className="preview__bar">
        <button type="button" className="back-button" data-testid="preview-back" onClick={closePreview}>
          <Icon name="back" size={20} strokeWidth={2} />
          <span>Back</span>
        </button>
      </div>
      <h1 id="preview-title" className="preview__title" data-testid="preview-title">
        {file.name}
      </h1>
      <p className="preview__meta">
        {[file.modifiedBy, new Date(file.modifiedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })].filter(Boolean).join(" · ")}
      </p>
      <div className="preview__actions">
        <button type="button" className="jolt-action" data-testid="preview-download" disabled={preview && !loaded && !error} onClick={() => void download()}>
          <Icon name="download" size={18} strokeWidth={2} />
          <span>Download</span>
        </button>
        <button type="button" className="jolt-action" data-testid="preview-share" disabled={preview && !loaded && !error} onClick={() => void share()}>
          <Icon name="share" size={18} strokeWidth={2} />
          <span>Share</span>
        </button>
        {named === "markdown" ? (
          <button type="button" className="jolt-action" data-testid="preview-edit" onClick={() => openEditor(file, "preview")}>
            <Icon name="doc" size={18} strokeWidth={2} />
            <span>Edit</span>
          </button>
        ) : null}
        {named === "markdown" && talk ? (
          <button type="button" className="jolt-action" data-testid="preview-talk-through" onClick={() => void startTalk({ kind: "preview", path: file.path }, file.name)}>
            <Icon name="mic" size={18} strokeWidth={2} />
            <span>Talk through</span>
          </button>
        ) : null}
      </div>
      {draft ? (
        <p className="preview__note" data-testid="preview-draft-note" role="status">
          Unsaved changes to this file are kept on this phone. Edit to carry on, save or discard them.
        </p>
      ) : null}
      {note ? (
        <p className="preview__note" role="status">
          {note}
        </p>
      ) : null}
      {named === "image" ? (
        <p className="preview__collide" data-testid="preview-collide-note">
          To mark it up, open it in Collide on a PC: it is in Shared there too.
        </p>
      ) : null}
      <div className="preview__body">
        {!preview ? (
          <p className="preview__empty">
            {named === "none" ? "No preview for this kind of file." : "This file is too big to preview on the phone."} Download it or share it to another
            app.
          </p>
        ) : error ? (
          <p className="preview__empty">Netting did not answer, and this file is not saved on the phone yet.</p>
        ) : !loaded ? (
          <p className="preview__empty" aria-busy="true">
            Loading…
          </p>
        ) : kind === "image" ? (
          <img className="preview__image" data-testid="preview-image" src={loaded.url} alt={file.name} />
        ) : kind === "pdf" ? (
          canShowPdf() ? (
            <iframe className="preview__pdf" data-testid="preview-pdf" src={loaded.url} title={file.name} />
          ) : (
            <div className="preview__fallback" data-testid="preview-pdf-fallback">
              <p>This browser can't show PDFs inside Hoard.</p>
              <a className="jolt-action jolt-action--primary" href={loaded.url} target="_blank" rel="noopener">
                Open PDF
              </a>
            </div>
          )
        ) : kind === "markdown" ? (
          <article className="preview__markdown md" data-testid="preview-markdown">
            <Markdown source={text} />
          </article>
        ) : kind === "text" ? (
          <pre className="preview__text" data-testid="preview-text">
            {text}
          </pre>
        ) : (
          <p className="preview__empty">This file's contents don't match its name, so it is not shown. Download it to open it elsewhere.</p>
        )}
      </div>
    </section>
  );
}
