// T4: the right sidebar's Clipboard list (design/screens Main, right panel): the active session's communal clips,
// newest first, each with its name, the origin label and the source PC. T5 adds the row actions (Copy · Unpin · Open)
// and Copies.
import { Icon } from "../ds";
import { ORIGIN_LABEL, type Clip } from "../native/clip";

const TYPE_ICON: Record<Clip["type"], string> = { snip: "image", markdown: "file-text", image: "image", text: "type", file: "file" };

/** "09:30" today, else "11 Dec 09:30" (the PC's clock and locale). */
export function clipTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

export function ClipList({ clips }: { clips: readonly Clip[] }) {
  return (
    <>
      <ul className="cliplist" aria-label="Clipboard">
        {clips.map((c) => (
          <li key={c.id} className="clipitem" data-clip-id={c.id} title={c.pullOnly ? `${c.name}: larger than 100 MB, kept on ${c.sourcePC} for pulling` : c.name}>
            <Icon name={TYPE_ICON[c.type]} size={14} />
            <span className="cn">{c.name}</span>
            <span className="cm">
              <span className="origin">{ORIGIN_LABEL[c.origin]}</span>
              <span aria-hidden="true">·</span>
              <span className="pc">{c.sourcePC}</span>
              {c.pullOnly && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>pull only</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <time dateTime={c.createdAt}>{clipTime(c.createdAt)}</time>
            </span>
          </li>
        ))}
      </ul>
      {clips.length === 0 && <p className="empty">Nothing pinned yet. Pinned clips from every PC in the session show here.</p>}
    </>
  );
}
