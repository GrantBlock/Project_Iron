// T4: the right sidebar's Clipboard list (design/screens Main, right panel): the active session's communal clips,
// newest first, each with its name, the origin label and the source PC.
// T5: the row actions (Clipboard: Copy · Unpin · Open; Copies: Pin · Copy), the Copies list, the Other PCs list of
// Pull, and the right sidebar itself: Clipboard then Copies, each collapsible, lists capped at 5 rows then scroll
// (shell.css), Copies filling to the bottom. Run 1 has no other rows.
import { useId, type ReactNode } from "react";
import { Icon } from "../ds";
import { ORIGIN_LABEL, type Clip, type ClipOrigin } from "../native/clip";
import type { LocalClip } from "../native/clipboard/types";
import type { PeerClip } from "./clips";
import { opensAsCollide } from "../collide/files";

const TYPE_ICON: Record<string, string> = { snip: "image", markdown: "file-text", image: "image", text: "type", file: "file" };

/** "09:30" today, else "11 Dec 09:30" (the PC's clock and locale). */
export function clipTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

function RowButton({ label, icon, onClick, disabled, title }: { label: string; icon: string; onClick?: () => void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" className="rowbtn" aria-label={label} title={title ?? label} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={14} />
    </button>
  );
}

function Meta({ origin, pc, at, extra }: { origin: ClipOrigin; pc: string; at: string; extra?: string }) {
  return (
    <span className="cm">
      <span className="origin">{ORIGIN_LABEL[origin]}</span>
      <span aria-hidden="true">·</span>
      <span className="pc">{pc}</span>
      {extra && (
        <>
          <span aria-hidden="true">·</span>
          <span className="tagged">{extra}</span>
        </>
      )}
      <span aria-hidden="true">·</span>
      <time dateTime={at}>{clipTime(at)}</time>
    </span>
  );
}

export interface ClipActions {
  onCopy?: (c: Clip) => void;
  onUnpin?: (c: Clip) => void;
  onOpen?: (c: Clip) => void;
  /** S2: open a snip, a Markdown clip or a .collide file clip as a Collide tab in the session in front. */
  onOpenCollide?: (c: Clip) => void;
}

/** S2: the row action's name (the only place it is named). */
const OPEN_IN_COLLIDE = "Open in Collide";

export function ClipList({ clips, onCopy, onUnpin, onOpen, onOpenCollide }: { clips: readonly Clip[] } & ClipActions) {
  const actions = !!(onCopy || onUnpin || onOpen || onOpenCollide);
  return (
    <>
      <ul className="cliplist" aria-label="Clipboard">
        {clips.map((c) => (
          <li key={c.id} className="clipitem" data-clip-id={c.id} title={c.pullOnly ? `${c.name}: larger than 100 MB, kept on ${c.sourcePC} for pulling` : c.name}>
            <Icon name={TYPE_ICON[c.type] ?? "file"} size={14} />
            <span className="cn">{c.name}</span>
            {actions && (
              <span className="acts">
                <RowButton label="Copy" icon="copy" title="Copy to this PC's clipboard" onClick={() => onCopy?.(c)} />
                <RowButton label="Unpin" icon="pin-off" title="Unpin from the session's clipboard" onClick={() => onUnpin?.(c)} />
                <RowButton label="Open" icon="external-link" title="Open with its app" onClick={() => onOpen?.(c)} />
                {onOpenCollide && opensAsCollide(c) && <RowButton label={OPEN_IN_COLLIDE} icon="pen-line" onClick={() => onOpenCollide(c)} />}
              </span>
            )}
            <Meta origin={c.origin} pc={c.sourcePC} at={c.createdAt} extra={c.pullOnly ? "pull only" : undefined} />
          </li>
        ))}
      </ul>
      {clips.length === 0 && <p className="empty">Nothing pinned yet. Pinned clips from every PC in the session show here.</p>}
    </>
  );
}

export function CopyList({ copies, onPin, onCopy }: { copies: readonly LocalClip[]; onPin: (c: LocalClip) => void; onCopy: (c: LocalClip) => void }) {
  return (
    <>
      <ul className="cliplist" aria-label="Copies">
        {copies.map((c) => (
          <li key={c.id} className="clipitem" data-clip-id={c.id} title={c.flagged ? `${c.name}: masked, it looks like a password, key or token` : c.name}>
            <Icon name={c.flagged ? "eye-off" : (TYPE_ICON[c.type] ?? "file")} size={14} />
            <span className="cn">{c.name}</span>
            <span className="acts">
              <RowButton label="Pin" icon="pin" title={c.flagged ? "A masked copy is never pinned" : "Pin to the session's clipboard"} disabled={c.flagged} onClick={() => onPin(c)} />
              <RowButton label="Copy" icon="copy" title="Copy to this PC's clipboard" onClick={() => onCopy(c)} />
            </span>
            <Meta origin={c.origin} pc={c.sourcePC} at={c.createdAt} extra={c.flagged ? "Masked" : undefined} />
          </li>
        ))}
      </ul>
      {copies.length === 0 && <p className="empty">Nothing copied yet. What you copy on this PC while the session is in front shows here.</p>}
    </>
  );
}

export function PeerList({ rows, loading, onPull }: { rows: readonly PeerClip[]; loading: boolean; onPull: (r: PeerClip) => void }) {
  return (
    <div className="peers">
      <ul className="cliplist" aria-label="Other PCs">
        {rows.map((r) => (
          <li key={`${r.pc}/${r.clip.id}`} className="clipitem" data-clip-id={r.clip.id} title={r.clip.preview || r.clip.name}>
            <Icon name={TYPE_ICON[r.clip.type] ?? "file"} size={14} />
            <span className="cn">{r.clip.name}</span>
            <span className="acts">
              <RowButton label="Pull" icon="arrow-down-to-line" title={`Pull from ${r.pc} into Copies`} onClick={() => onPull(r)} />
            </span>
            <span className="cm">
              <span className="pc">{r.pc}</span>
              {r.clip.preview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="pv">{r.clip.preview}</span>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="empty">{loading ? "Asking the other PCs…" : "No other PC has copies in this session."}</p>}
    </div>
  );
}

function Section({ title, collapsed, onToggle, count, grow, children, extra }: { title: string; collapsed: boolean; onToggle: () => void; count?: number; grow?: boolean; children: ReactNode; extra?: ReactNode }) {
  const id = useId();
  return (
    <section className={grow ? "clipsec fill" : "clipsec"} aria-labelledby={id}>
      <div className="head">
        <h3 id={id} className="label">
          <button type="button" className="sectog" aria-expanded={!collapsed} onClick={onToggle}>
            <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={14} />
            {title}
          </button>
        </h3>
        <span className="grow" />
        {extra}
        {count !== undefined && (
          <span className="label" data-testid={title === "Clipboard" ? "clip-count" : "copy-count"}>
            {count}
          </span>
        )}
      </div>
      {!collapsed && children}
    </section>
  );
}

export interface RightSidebarProps extends ClipActions {
  hasSession: boolean;
  clips: readonly Clip[];
  copies: readonly LocalClip[];
  clipboardCollapsed: boolean;
  copiesCollapsed: boolean;
  onToggleClipboard: () => void;
  onToggleCopies: () => void;
  onPin: (c: LocalClip) => void;
  onCopyLocal: (c: LocalClip) => void;
  pullOpen: boolean;
  onTogglePull: () => void;
  peers: readonly PeerClip[];
  peersLoading: boolean;
  onPull: (r: PeerClip) => void;
  /** T8b: Frag's parts around Clipboard and Copies (src/frag/FragAdapter.tsx FragSidebarParts); only in the desktop app. */
  fragParts?: (inner: ReactNode) => ReactNode;
}

export function RightSidebar(p: RightSidebarProps) {
  const inner = (
    <>
      <Section title="Clipboard" collapsed={p.clipboardCollapsed} onToggle={p.onToggleClipboard} count={p.hasSession ? p.clips.length : undefined}>
        {p.hasSession ? <ClipList clips={p.clips} onCopy={p.onCopy} onUnpin={p.onUnpin} onOpen={p.onOpen} onOpenCollide={p.onOpenCollide} /> : <p className="empty">Open a session to see its clipboard. Pinned clips from every PC in the session show here.</p>}
      </Section>
      <Section
        title="Copies"
        grow
        collapsed={p.copiesCollapsed}
        onToggle={p.onToggleCopies}
        count={p.hasSession ? p.copies.length : undefined}
        extra={
          <button type="button" className="pulltog label" aria-expanded={p.pullOpen && !p.copiesCollapsed} disabled={!p.hasSession} title="Show the other PCs' recent copies in this session" onClick={p.onTogglePull}>
            <Icon name="arrow-down-to-line" size={14} />
            Pull
          </button>
        }
      >
        {p.hasSession ? <CopyList copies={p.copies} onPin={p.onPin} onCopy={p.onCopyLocal} /> : <p className="empty">Open a session to see this PC's copies.</p>}
        {p.hasSession && p.pullOpen && <PeerList rows={p.peers} loading={p.peersLoading} onPull={p.onPull} />}
      </Section>
    </>
  );
  return (
    <aside className={p.fragParts ? "clip withfrag" : "clip"} aria-label="Clipboard" data-testid="clipboard">
      {p.fragParts ? p.fragParts(inner) : inner}
    </aside>
  );
}
