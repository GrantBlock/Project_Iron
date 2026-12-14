import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Icon } from "./Icon";

export type ComposerMode = "ask" | "note";

type Picked = { file: File; url: string | null };

const thumb = (f: File) => {
  try {
    return typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : null;
  } catch {
    return null;
  }
};
const drop = (p: Picked) => {
  if (p.url) URL.revokeObjectURL(p.url);
};

export type ComposerProps = {
  /** The target session's title ("No session yet" until sessions load). */
  context?: string | null;
  mode: ComposerMode;
  /** false while no host is reachable: Ask is removed (AI rule) and the mode is Note. */
  askAvailable: boolean;
  onMode: (m: ComposerMode) => void;
  /** No target session: nothing can be sent. */
  disabled?: boolean;
  onSend: (text: string, files: File[], mode: ComposerMode) => void;
};

/** The light island, shared by Home and the Frag thread (H6): Ask / Note switch, text, Add photo, Send. */
export function MobileComposer({ context, mode, askAvailable, onMode, disabled = false, onSend }: ComposerProps) {
  const [draft, setDraft] = useState("");
  const [photos, setPhotos] = useState<Picked[]>([]);
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const live = useRef(photos);
  live.current = photos;
  useEffect(() => () => live.current.forEach(drop), []);

  const canSend = !disabled && (draft.trim().length > 0 || photos.length > 0);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    const files = photos.map((p) => p.file);
    photos.forEach(drop);
    setPhotos([]);
    setDraft("");
    if (fileRef.current) fileRef.current.value = "";
    onSend(draft.trim(), files, mode);
  };
  const pick = (list: FileList | null) => {
    const added = [...(list ?? [])].map((file) => ({ file, url: thumb(file) }));
    if (added.length) setPhotos((cur) => [...cur, ...added]);
    if (fileRef.current) fileRef.current.value = "";
  };
  const remove = (i: number) =>
    setPhotos((cur) => {
      const p = cur[i];
      if (p) drop(p);
      return cur.filter((_, j) => j !== i);
    });

  return (
    <div className="composer" data-testid="composer">
      <div className="composer__context" data-testid="composer-context">
        To session · {context ?? "No session yet"}
      </div>
      {photos.length > 0 ? (
        <ul className="composer__attachments" data-testid="composer-attachments" aria-label="Photos to send">
          {photos.map((p, i) => (
            <li key={p.url ?? `${p.file.name}-${i}`} className="composer__attachment" data-testid="composer-attachment">
              {p.url ? <img src={p.url} alt="" className="composer__thumb" /> : null}
              <span className="composer__attachment-name">{p.file.name || "Photo"}</span>
              <button
                type="button"
                className="composer__attachment-remove"
                data-testid="composer-attachment-remove"
                aria-label={`Remove ${p.file.name || "photo"}`}
                onClick={() => remove(i)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form className="composer__island" onSubmit={submit}>
        <div className="composer__modes" role="group" aria-label="Composer mode">
          {askAvailable ? (
            <button type="button" className="composer__mode" data-testid="composer-mode-ask" aria-pressed={mode === "ask"} onClick={() => onMode("ask")}>
              Ask
            </button>
          ) : null}
          <button type="button" className="composer__mode" data-testid="composer-mode-note" aria-pressed={mode === "note"} onClick={() => onMode("note")}>
            Note
          </button>
        </div>
        <label htmlFor={inputId} className="visually-hidden">
          Message
        </label>
        <input
          id={inputId}
          className="composer__input"
          data-testid="composer-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={mode === "ask" ? "Ask Frag…" : "Add a note…"}
          autoComplete="off"
          enterKeyHint="send"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="composer-photo-input"
          onChange={(e) => pick(e.target.files)}
        />
        <button type="button" className="composer__icon-button" data-testid="composer-add-photo" aria-label="Add photo" onClick={() => fileRef.current?.click()}>
          <Icon name="camera" size={22} strokeWidth={1.8} />
        </button>
        <button type="submit" className="composer__send" data-testid="composer-send" aria-label="Send" disabled={!canSend}>
          <Icon name="send" size={20} strokeWidth={2} />
        </button>
      </form>
    </div>
  );
}
