// The viewing area (Grant 2026-12-11): a bar with Take shot (the main action), Add photo (a picture for context) and
// New session; the shown shot or photo; and a strip of every item in the session, newest first, to show any of them.
import { useRef } from "react";
import { FragMark, Icon } from "../ds";
import { currentItem, type Session } from "./session";

export interface SessionViewProps {
  session: Session;
  /** Take a shot; undefined when this is not the desktop app (the button is then disabled). */
  onTakeShot?: () => void;
  shooting?: boolean;
  onAddPhoto: (file: File) => void;
  onSelect: (id: string) => void;
  onNewSession: () => void;
  /** True when there is anything to clear (shots, photos or chat). */
  canReset: boolean;
}

export function SessionView({ session, onTakeShot, shooting = false, onAddPhoto, onSelect, onNewSession, canReset }: SessionViewProps) {
  const file = useRef<HTMLInputElement>(null);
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
        <button type="button" className="btn" onClick={() => file.current?.click()} title="Add a photo for context">
          <Icon name="image-plus" size={15} />
          Add photo
        </button>
        <input
          ref={file}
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
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={onNewSession} disabled={!canReset} title="Clear the shots, photos and chat">
          <Icon name="rotate-ccw" size={15} />
          New session
        </button>
      </div>
      {cur ? (
        <div className="stage" data-testid="stage">
          <img src={cur.dataUrl} alt={cur.name} />
        </div>
      ) : (
        <div className="blank" data-testid="empty-area">
          <div className="in">
            <span className="markwrap">
              <FragMark size={56} />
            </span>
            <b>No shots yet</b>
            <span>Take shot hides Frag, captures your screen and shows it here. Add photo brings in a picture for context.</span>
          </div>
        </div>
      )}
      {session.items.length > 0 && (
        <div className="strip" role="list" aria-label="Shots in this session">
          {[...session.items].reverse().map((i) => (
            <button key={i.id} type="button" role="listitem" className="thumb" aria-current={i.id === session.current} title={`Show ${i.name}`} onClick={() => onSelect(i.id)}>
              <img src={i.dataUrl} alt="" />
              <span>{i.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
