// The viewing area of one session (Grant 2026-12-11): a bar with Take shot (the main action), Add photo (a picture for
// context) and, T7 (D13), Open file (an image, a PDF or a Markdown file) and Open web page (an http/https address); the
// shown item; and a strip of every item in the session, newest first, to show any of them. Sessions are the header tabs.
import { useEffect, useRef, useState } from "react";
import { FragMark, Icon } from "../ds";
import { currentItem, pageAddress, type Session, type SessionItem } from "./session";

/** What Open file's picker offers (T7): images, PDF and Markdown. */
export const OPEN_FILE_ACCEPT = "image/*,.pdf,application/pdf,.md,.markdown,text/markdown";
export const BAD_ADDRESS = "Enter a web address that starts with http:// or https://.";

export interface SessionViewProps {
  session: Session;
  /** Take a shot; undefined when this is not the desktop app (the button is then disabled). */
  onTakeShot?: () => void;
  shooting?: boolean;
  onAddPhoto: (file: File) => void;
  /** T7: Open file picked a file (the shell checks its type). */
  onOpenFile: (file: File) => void;
  /** T7: Open web page accepted an http(s) address. */
  onOpenPage: (url: string) => void;
  onSelect: (id: string) => void;
  /** T9: Pin / unpin a shot (kept from retention); no Pin buttons without it. */
  onPin?: (id: string) => void;
  /** T9: Settings retentionDays, for the "removed after N days" placeholder. */
  retentionDays?: number;
}

/** T9: what a shot whose file retention removed shows instead of its picture. */
export const removedText = (days: number) => `This shot was removed after ${days} days (Settings → Keep shots). Pin a shot to keep it.`;

/** T7: the address dialog of Open web page. Escape or Cancel closes it; only http: and https: are accepted. */
function OpenPageDialog({ onOpen, onCancel }: { onOpen: (url: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  const open = () => {
    const url = pageAddress(text);
    if (!url) {
      setBad(true);
      box.current?.focus();
      return;
    }
    onOpen(url);
  };
  return (
    <div
      className="sharedlg pagedlg"
      role="dialog"
      aria-modal="true"
      aria-label="Open web page"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <b>Open web page</b>
      <label className="field">
        <span className="hint">Web address</span>
        <input
          ref={box}
          type="text"
          inputMode="url"
          aria-label="Web address"
          aria-invalid={bad}
          placeholder="https://"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setBad(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              open();
            }
          }}
        />
      </label>
      {bad && (
        <span className="hint" role="alert">
          {BAD_ADDRESS}
        </span>
      )}
      <div className="btnrow">
        <button type="button" className="btn primary" onClick={open}>
          Open
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** The shown item on the stage: a picture, a Markdown file's text, a PDF, or a web page in a sandboxed frame. */
function Stage({ item, retentionDays }: { item: SessionItem; retentionDays: number }) {
  if (item.kind === "shot" && item.missing) {
    return (
      <div className="stage" data-testid="stage">
        <div className="removed" data-testid="shot-removed">
          <Icon name="image-off" size={28} />
          <b>{item.name}</b>
          <span>{removedText(retentionDays)}</span>
        </div>
      </div>
    );
  }
  if (item.kind === "file" && item.doc === "markdown") {
    return (
      <div className="stage" data-testid="stage">
        <pre className="docmd" data-testid="doc-markdown">
          {item.text ?? ""}
        </pre>
      </div>
    );
  }
  if (item.kind === "file" && item.doc === "pdf") {
    return (
      <div className="stage" data-testid="stage">
        <iframe className="docframe" data-testid="doc-pdf" title={item.name} src={item.src} />
      </div>
    );
  }
  if (item.kind === "page") {
    // No scripts with same-origin rights, no pop-ups, no top navigation: the page cannot reach Frag (A).
    return (
      <div className="stage" data-testid="stage">
        <iframe className="docframe" data-testid="page-frame" title={item.name} src={item.url} sandbox="allow-scripts" referrerPolicy="no-referrer" />
      </div>
    );
  }
  return (
    <div className="stage" data-testid="stage">
      <img src={item.dataUrl} alt={item.name} />
    </div>
  );
}

const THUMB_ICON = { file: "file-text", page: "globe" } as const;

export function SessionView({ session, onTakeShot, shooting = false, onAddPhoto, onOpenFile, onOpenPage, onSelect, onPin, retentionDays = 7 }: SessionViewProps) {
  const photo = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const pageButton = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const closeDialog = () => {
    setAsking(false);
    pageButton.current?.focus();
  };
  const cur = currentItem(session);
  return (
    <div className="session" data-testid="session-view">
      <div className="vbar">
        <button
          type="button"
          className="btn primary"
          onClick={onTakeShot}
          disabled={!onTakeShot || shooting}
          title={onTakeShot ? "Hide Frag and take a shot of the screen" : "Take shot works in the desktop app"}
        >
          <Icon name="camera" size={15} />
          Take shot
        </button>
        <button type="button" className="btn" onClick={() => photo.current?.click()} title="Add a photo for context">
          <Icon name="image-plus" size={15} />
          Add photo
        </button>
        <button type="button" className="btn" onClick={() => file.current?.click()} title="Open an image, a PDF or a Markdown file in the viewing area">
          <Icon name="folder-open" size={15} />
          Open file
        </button>
        <button ref={pageButton} type="button" className="btn" aria-haspopup="dialog" aria-expanded={asking} onClick={() => setAsking(true)} title="Open a web page in the viewing area">
          <Icon name="globe" size={15} />
          Open web page
        </button>
        <input
          ref={photo}
          type="file"
          accept="image/*"
          hidden
          data-testid="photo-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onAddPhoto(f);
            e.target.value = "";
          }}
        />
        <input
          ref={file}
          type="file"
          accept={OPEN_FILE_ACCEPT}
          hidden
          data-testid="file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onOpenFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {asking && (
        <OpenPageDialog
          onCancel={closeDialog}
          onOpen={(url) => {
            closeDialog();
            onOpenPage(url);
          }}
        />
      )}
      {cur ? (
        <Stage item={cur} retentionDays={retentionDays} />
      ) : (
        <div className="blank" data-testid="empty-area">
          <div className="in">
            <span className="markwrap">
              <FragMark size={56} />
            </span>
            <b>No shots yet</b>
            <span>Take shot hides Frag, captures your screen and shows it here. Add photo brings in a picture for context; Open file and Open web page show a file or a page here.</span>
          </div>
        </div>
      )}
      {session.items.length > 0 && (
        <div className="strip" role="list" aria-label="Shots in this session">
          {[...session.items].reverse().map((i) => (
            // The entry selects on click (its Show button for the keyboard); T9: a shot also has a Pin toggle.
            <div key={i.id} role="listitem" aria-label={i.name} className="thumbwrap" onClick={() => onSelect(i.id)}>
              <button type="button" className="thumb" aria-current={i.id === session.current} aria-label={`Show ${i.name}`} title={`Show ${i.name}`}>
                {i.kind === "shot" && i.missing ? (
                  <span className="thumbicon" data-testid="shot-removed" title={removedText(retentionDays)}>
                    <Icon name="image-off" size={20} />
                    <span className="removedtxt">{`removed after ${retentionDays} days`}</span>
                  </span>
                ) : i.dataUrl ? (
                  <img src={i.dataUrl} alt="" />
                ) : (
                  <span className="thumbicon" aria-hidden="true">
                    <Icon name={THUMB_ICON[i.kind === "page" ? "page" : "file"]} size={20} />
                  </span>
                )}
                <span>{i.name}</span>
              </button>
              {onPin && i.kind === "shot" && i.path && (
                <button
                  type="button"
                  className="pin"
                  aria-label={`Pin ${i.name}`}
                  aria-pressed={!!i.pinned}
                  title={i.pinned ? "Pinned: kept after the retention days. Click to unpin" : "Pin: keep this shot after the retention days"}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPin(i.id);
                  }}
                >
                  <Icon name="pin" size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
