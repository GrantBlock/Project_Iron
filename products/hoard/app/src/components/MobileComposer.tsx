import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { photoError, preparePhoto, type PreparedPhoto } from "../frag/photos";
import { canRecord, elapsedText, recordError, startRecording, type Clip, type Recording } from "../frag/recorder";
import { Icon } from "./Icon";

export type ComposerMode = "ask" | "note";

type Picked = { file: File; url: string | null; prepared: PreparedPhoto };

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
  /** H11: `audio` is the recorded clip (Note only), uploaded on Send. */
  onSend: (text: string, photos: PreparedPhoto[], mode: ComposerMode, audio?: Clip) => void;
  /** H11: true from Record until Stop (for `__hoard.state().frag.recording`). */
  onRecording?: (on: boolean) => void;
};

type Rec = { handle: Recording; startedAt: number };

/** The light island, shared by Home and the Frag thread (H6): Ask / Note switch, text, Add photo, Send. */
export function MobileComposer({ context, mode, askAvailable, onMode, disabled = false, onSend, onRecording }: ComposerProps) {
  const [draft, setDraft] = useState("");
  // H11: Record (Note mode, tap to start, tap to stop), the clip waiting for Send, and why recording could not start.
  const [rec, setRec] = useState<Rec | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [clip, setClip] = useState<Clip | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const recRef = useRef(rec);
  recRef.current = rec;
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const recordable = canRecord();
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [pickError, setPickError] = useState<string | null>(null);
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const live = useRef(photos);
  live.current = photos;
  useEffect(() => () => live.current.forEach(drop), []);
  // Leaving the composer stops the microphone and drops an unsent clip.
  useEffect(
    () => () => {
      recRef.current?.handle?.cancel();
      const c = clipRef.current;
      if (c?.url) URL.revokeObjectURL(c.url);
    },
    [],
  );
  const recording = rec !== null;
  useEffect(() => onRecording?.(recording), [recording, onRecording]);
  useEffect(() => () => onRecording?.(false), [onRecording]);
  // The elapsed time counts up while recording.
  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [recording]);
  // Ask has no Record (and cannot be chosen while recording); a clip waits for the next Note.
  const noteMode = mode === "note";

  const starting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const startRec = async () => {
    if (recRef.current || clip || starting.current) return;
    starting.current = true;
    setRecError(null);
    try {
      const handle = await startRecording();
      if (!mounted.current) return handle.cancel();
      const at = Date.now();
      setRec({ handle, startedAt: at });
      setNow(at);
    } catch (e) {
      if (mounted.current) setRecError(recordError(e));
    } finally {
      starting.current = false;
    }
  };
  const stopRec = async () => {
    const r = recRef.current;
    if (!r) return;
    recRef.current = null;
    setRec(null);
    try {
      const c = await r.handle.stop();
      if (mounted.current) setClip(c);
      else if (c.url) URL.revokeObjectURL(c.url);
    } catch {
      if (mounted.current) setRecError("Nothing was recorded. Try again.");
    }
  };
  const removeClip = () => {
    if (clip?.url) URL.revokeObjectURL(clip.url);
    setClip(null);
  };

  const sendClip = noteMode ? clip : null;
  const canSend = !disabled && !recording && (draft.trim().length > 0 || photos.length > 0 || sendClip !== null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    const files = photos.map((p) => p.prepared);
    photos.forEach(drop);
    setPhotos([]);
    setDraft("");
    setPickError(null);
    setRecError(null);
    if (fileRef.current) fileRef.current.value = "";
    // The clip's object URL now belongs to the sent note (it plays from the phone's copy while it waits).
    if (sendClip) setClip(null);
    onSend(draft.trim(), files, mode, sendClip ?? undefined);
  };
  // Each photo is cleaned (location removed, H5) when picked, so its notice shows before it is sent.
  const pick = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (fileRef.current) fileRef.current.value = "";
    const added: Picked[] = [];
    let error: string | null = null;
    for (const file of files) {
      try {
        added.push({ file, url: thumb(file), prepared: await preparePhoto(file) });
      } catch (e) {
        error = photoError(e);
      }
    }
    setPickError(error);
    if (added.length) setPhotos((cur) => [...cur, ...added]);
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
              <span className="composer__attachment-text">
                <span className="composer__attachment-name">{p.file.name || "Photo"}</span>
                <span className="composer__attachment-note" data-testid="composer-attachment-note">
                  {p.prepared.note}
                </span>
              </span>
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
      {noteMode && clip ? (
        <div className="composer__audio" data-testid="composer-audio">
          <audio className="composer__player" controls src={clip.url ?? undefined} preload="metadata" aria-label="Recorded audio" />
          <button type="button" className="composer__attachment-remove" data-testid="composer-audio-remove" aria-label="Remove recording" onClick={removeClip}>
            ×
          </button>
        </div>
      ) : null}
      {recording ? (
        <div className="composer__recording" data-testid="composer-recording" role="status" aria-live="polite">
          <span className="composer__rec-dot" aria-hidden="true" />
          <span className="composer__rec-label">Recording</span>
          <span className="composer__rec-time" data-testid="composer-recording-time" aria-label="Elapsed">
            {elapsedText(now - (rec?.startedAt ?? now))}
          </span>
          <button type="button" className="composer__rec-stop" data-testid="composer-record-stop" onClick={() => void stopRec()}>
            Stop
          </button>
        </div>
      ) : null}
      {recError && noteMode ? (
        <p className="composer__error" role="alert" data-testid="composer-record-error">
          {recError}
        </p>
      ) : null}
      {pickError ? (
        <p className="composer__error" role="alert" data-testid="composer-photo-error">
          {pickError}
        </p>
      ) : null}
      <form className="composer__island" onSubmit={submit}>
        <div className="composer__modes" role="group" aria-label="Composer mode">
          {askAvailable ? (
            <button
              type="button"
              className="composer__mode"
              data-testid="composer-mode-ask"
              aria-pressed={mode === "ask"}
              disabled={recording}
              title={recording ? "Stop the recording first" : undefined}
              onClick={() => onMode("ask")}
            >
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
          onChange={(e) => void pick(e.target.files)}
        />
        <button type="button" className="composer__icon-button" data-testid="composer-add-photo" aria-label="Add photo" onClick={() => fileRef.current?.click()}>
          <Icon name="camera" size={22} strokeWidth={1.8} />
        </button>
        {noteMode && recordable && !recording ? (
          <button
            type="button"
            className="composer__icon-button"
            data-testid="composer-record"
            aria-label={clip ? "Record (remove the recording first)" : "Record audio"}
            disabled={clip !== null}
            onClick={() => void startRec()}
          >
            <Icon name="mic" size={22} strokeWidth={1.8} />
          </button>
        ) : null}
        <button type="submit" className="composer__send" data-testid="composer-send" aria-label="Send" disabled={!canSend}>
          <Icon name="send" size={20} strokeWidth={2} />
        </button>
      </form>
    </div>
  );
}
