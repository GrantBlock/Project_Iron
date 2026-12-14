// S2a File preview (H5): image, PDF (the browser's own viewer in a frame where it has one, else Open / Download; no
// pdf.js), Markdown (rendered, raw HTML shown as text), text (textContent). Download, Share out (navigator.share with
// the file when present, else Download). On .md: Edit (disabled until H8). On images: the "Open in Collide" note.
// The file is read with the bearer token through the client (LRU body cache); the page only sees blob: URLs.
import { useEffect, useMemo, useState } from "react";
import type { FileEntry } from "@hoard/netting-api";
import { Icon } from "../../components/Icon";
import { blobType, fileBytes, viewKind } from "../../jolt/files";
import { Markdown } from "../../jolt/markdown";
import { closePreview } from "../../jolt/store";

type Loaded = { bytes: Uint8Array; url: string; blob: Blob };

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
  const kind = viewKind(file);
  const type = blobType(file);

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    fileBytes(file).then(
      (bytes) => {
        if (!live) return;
        const blob = new Blob([bytes as unknown as BlobPart], { type });
        url = URL.createObjectURL(blob);
        setLoaded({ bytes, url, blob });
      },
      () => live && setError(true),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, type]);

  const text = useMemo(() => (loaded && (kind === "markdown" || kind === "text") ? new TextDecoder().decode(loaded.bytes) : ""), [loaded, kind]);

  const download = () => loaded && save(file.name, loaded.url);
  const share = async () => {
    if (!loaded) return;
    const f = new File([loaded.blob], file.name, { type });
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
    download();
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
        <button type="button" className="jolt-action" data-testid="preview-download" disabled={!loaded} onClick={download}>
          <Icon name="download" size={18} strokeWidth={2} />
          <span>Download</span>
        </button>
        <button type="button" className="jolt-action" data-testid="preview-share" disabled={!loaded} onClick={() => void share()}>
          <Icon name="share" size={18} strokeWidth={2} />
          <span>Share</span>
        </button>
        {kind === "markdown" ? (
          <button type="button" className="jolt-action" data-testid="preview-edit" disabled title="Editing on the phone comes in a later update">
            <Icon name="doc" size={18} strokeWidth={2} />
            <span>Edit</span>
          </button>
        ) : null}
      </div>
      {note ? (
        <p className="preview__note" role="status">
          {note}
        </p>
      ) : null}
      {kind === "image" ? (
        <p className="preview__collide" data-testid="preview-collide-note">
          To mark it up, open it in Collide on a PC: it is in Shared there too.
        </p>
      ) : null}
      <div className="preview__body">
        {error ? (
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
          <p className="preview__empty">No preview for this kind of file. Download it or share it to another app.</p>
        )}
      </div>
    </section>
  );
}
