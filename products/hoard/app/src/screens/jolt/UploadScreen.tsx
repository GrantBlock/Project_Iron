// S2c Upload photo (H5, design/screens/Camera.dc.html): camera or library, destination folder (default
// Shared/Hoard/Photos/YYYY-MM/ (A), or pick one), queue with progress and Retry. Location is removed on the phone
// before hashing and sending (src/jolt/exif.ts); uploads go through H2's resumable uploads, then POST /jolt/files.
import { useEffect, useRef, useState } from "react";
import type { FileEntry } from "@hoard/netting-api";
import { Icon } from "../../components/Icon";
import { crumbs, listFolder, parentOf, ROOT } from "../../jolt/files";
import { addPhotos, closeUpload, currentDest, retryUpload, setDest, type JoltView, type UploadRow } from "../../jolt/store";

const shown = (path: string) => `${path.replace(/^\//, "")}/`;

export function UploadScreen({ view }: { view: JoltView }) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const dest = currentDest();
  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) void addPhotos(files);
  };
  return (
    <section className="screen upload" data-testid="screen-upload" aria-labelledby="upload-heading">
      <div className="preview__bar">
        <button type="button" className="back-button" data-testid="upload-back" onClick={closeUpload}>
          <Icon name="back" size={20} strokeWidth={2} />
          <span>Jolt</span>
        </button>
      </div>
      <h1 id="upload-heading" className="jolt__title">
        Photo for Collide
      </h1>
      <div className="upload__pick">
        <button type="button" className="upload__source upload__source--primary" data-testid="upload-camera-button" onClick={() => camera.current?.click()}>
          <Icon name="camera" size={26} strokeWidth={1.6} />
          <span>Take photo</span>
        </button>
        <button type="button" className="upload__source" data-testid="upload-library-button" onClick={() => library.current?.click()}>
          <Icon name="image" size={26} strokeWidth={1.6} />
          <span>From library</span>
        </button>
        <input ref={camera} className="visually-hidden" type="file" accept="image/*" capture="environment" data-testid="upload-camera-input" tabIndex={-1} aria-hidden="true" onChange={onPick} />
        <input ref={library} className="visually-hidden" type="file" accept="image/*" multiple data-testid="upload-library-input" tabIndex={-1} aria-hidden="true" onChange={onPick} />
      </div>
      <div className="upload__rows">
        <div className="upload__dest">
          <span className="upload__dest-text">
            <span className="upload__label">Save to</span>
            <span className="upload__dest-path" data-testid="upload-dest">
              {shown(dest)}
            </span>
          </span>
          <button type="button" className="upload__change" data-testid="upload-dest-change" onClick={() => setPicking(true)}>
            Change
          </button>
        </div>
        <p className="upload__note" data-testid="upload-location-note">
          Location removed from JPEG, PNG and WebP photos · date, camera and orientation kept. HEIC is sent as it is, location
          included.
        </p>
      </div>
      <section className="upload__queue" aria-labelledby="upload-queue">
        <h2 id="upload-queue" className="clip-group__label">
          Queue
        </h2>
        {view.uploads.length === 0 ? <p className="clip-group__empty">No photos sent yet.</p> : null}
        {view.uploads.map((u) => (
          <QueueRow key={u.id} u={u} />
        ))}
      </section>
      {picking ? (
        <FolderPicker
          start={ROOT}
          onCancel={() => setPicking(false)}
          onSelect={(p) => {
            setDest(p);
            setPicking(false);
          }}
        />
      ) : null}
    </section>
  );
}

function label(u: UploadRow) {
  if (u.state === "done") return `In ${shown(u.folder)}${u.removed ? " · Location removed" : ""}`;
  if (u.state === "failed") return u.error ?? `Stopped at ${u.progress}%`;
  if (u.state === "queued") return "Waiting";
  return `${u.progress}%`;
}

function QueueRow({ u }: { u: UploadRow }) {
  return (
    <div className="upload-row" data-testid="upload-row" data-state={u.state} data-progress={u.progress}>
      <div className="upload-row__top">
        <span className="upload-row__name" data-testid="upload-name">
          {u.name}
        </span>
        {u.state === "failed" && !u.fatal ? (
          <button type="button" className="upload-row__retry" data-testid="upload-retry" onClick={() => retryUpload(u.id)}>
            Retry
          </button>
        ) : null}
      </div>
      <span className="upload-row__status" role="status">
        {label(u)}
      </span>
      {u.note ? (
        <span className="upload-row__warn" data-testid="upload-note">
          {u.note}
        </span>
      ) : null}
      <div className="upload-row__bar" aria-hidden="true">
        <div style={{ width: `${u.progress}%` }} />
      </div>
    </div>
  );
}

/** Pick a destination folder under Shared: tap a folder to enter it, Up to go back, Save here to choose. */
function FolderPicker({ start, onSelect, onCancel }: { start: string; onSelect: (path: string) => void; onCancel: () => void }) {
  const [path, setPath] = useState(start);
  const [folders, setFolders] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    setFolders(null);
    listFolder(path).then(
      (l) => live && (setFolders(l.items.filter((f) => f.kind === "folder")), setError(false)),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, [path]);
  return (
    <div className="dialog-backdrop" onClick={onCancel}>
      <div className="dialog folder-picker" data-testid="folder-picker" role="dialog" aria-modal="true" aria-labelledby="folder-picker-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="folder-picker-title" className="dialog__title">
          Save photos to
        </h2>
        <p className="folder-picker__path" data-testid="folder-picker-path">
          {crumbs(path)
            .map((c) => c.name)
            .join("/")}
          /
        </p>
        <div className="folder-picker__list">
          {path !== ROOT ? (
            <button type="button" className="folder-picker__row folder-picker__row--up" onClick={() => setPath(parentOf(path))}>
              <Icon name="back" size={18} strokeWidth={2} />
              <span>Up</span>
            </button>
          ) : null}
          {error ? <p className="clip-group__empty">Netting did not answer.</p> : null}
          {folders?.length === 0 ? <p className="clip-group__empty">No folders inside.</p> : null}
          {(folders ?? []).map((f) => (
            <button key={f.id} type="button" className="folder-picker__row" data-testid="folder-picker-row" data-name={f.name} data-path={f.path} onClick={() => setPath(f.path)}>
              <Icon name="folder" size={18} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
        <div className="folder-picker__foot">
          <button type="button" className="jolt-action" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="jolt-action jolt-action--primary" data-testid="folder-picker-select" onClick={() => onSelect(path)}>
            Save here
          </button>
        </div>
      </div>
    </div>
  );
}
