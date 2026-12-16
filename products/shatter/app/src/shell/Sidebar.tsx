// The left panel (T1; Collide shell's Sidebar.tsx cut down; T2 Sessions): the mark, New session, Search, the Tags
// filter and the Sessions list (Recents: pinned first, then newest lastActivity first), then the footer with
// Appearance and Settings. T3: the mesh VPN's Connect / Disconnect button and the Nodes list above Sessions
// (improvement 1: each node with an online or offline mark, in words). T9: Open port and New VNC session under New session; Saved chats with T10; S13: Project Iron builds under them. A complementary landmark of
// its own ("Sessions"); the shell removes it when the left panel is hidden.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon, ShatterMark } from "../ds";
import type { VpnSnapshot } from "../native/bridge";
import { SESSION_STATES, type Session, type SessionPatch } from "../native/session";
import { SAMPLE_TAG } from "./sessions";

export interface SidebarProps {
  onAppearance: () => void;
  onSettings: () => void;
  /** T2: the sessions in list order. */
  sessions?: readonly Session[];
  /** The session whose tab is in front. */
  activeSession?: string | null;
  onNewSession?: () => void;
  onOpenSession?: (id: string) => void;
  onUpdateSession?: (id: string, patch: SessionPatch) => void;
  onExportSession?: (id: string) => void;
  /** Why the list could not be read (a Connected PC without its host), or null. */
  problem?: string | null;
  /** T3: the mesh VPN; Connect / Disconnect are absent where this build cannot control it. */
  vpn?: VpnSnapshot;
  onConnect?: () => void;
  onDisconnect?: () => void;
  /** T7: the sessions that have a shortcut (they get a Resume button), Resume and Copy as Markdown. */
  resumable?: ReadonlySet<string>;
  onResume?: (id: string) => void;
  onCopyMarkdown?: (id: string) => void;
  /** T9: Open port and New VNC session (absent = disabled: no session in front). */
  onOpenPort?: () => void;
  onNewVnc?: () => void;
  /** T10: the Saved chats region (SavedChats.tsx), under the Nodes. */
  chats?: ReactNode;
  /** S13: the Project Iron builds region (BuildsPanel.tsx), under the Saved chats. */
  builds?: ReactNode;
}

/** T3: Connect while off or not installed; Disconnect while connecting, connected or dropped. */
export const canDisconnect = (state: VpnSnapshot["state"]) => state === "connecting" || state === "connected" || state === "dropped";

function Nodes({ vpn, onConnect, onDisconnect }: { vpn: VpnSnapshot; onConnect?: () => void; onDisconnect?: () => void }) {
  const stop = canDisconnect(vpn.state);
  return (
    <div className="vpnsec">
      <div className="sec">
        <span className="label" id="nodes-head">
          Nodes {vpn.nodes.length > 0 && <span className="count">{String(vpn.nodes.length).padStart(2, "0")}</span>}
        </span>
        {stop ? (
          <button type="button" className="btn small" onClick={onDisconnect} disabled={!onDisconnect}>
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            className="btn small primary"
            onClick={onConnect}
            disabled={!onConnect || vpn.state === "not-installed"}
            title={onConnect ? undefined : "The mesh VPN is controlled from the Shatter desktop app."}
          >
            Connect
          </button>
        )}
      </div>
      {vpn.message && (
        <p className="sideempty vpnmsg" role={vpn.state === "not-installed" ? "alert" : undefined}>
          {vpn.message}
        </p>
      )}
      <ul className="nodes" role="list" aria-label="Nodes">
        {vpn.nodes.map((n) => (
          <li key={`${n.self ? "self" : "peer"}:${n.name}:${n.address}`} className={`node${n.online ? " on" : ""}`}>
            <span className="ndot" aria-hidden="true" />
            <span className="nname" title={n.name}>
              {n.name}
            </span>{" "}
            {n.self && <span className="badge">this PC</span>}{" "}
            <span className="nmeta">
              {n.address && <span className="mono">{n.address}</span>}
              {n.address && " · "}
              <span>{n.online ? "online" : "offline"}</span>
            </span>
          </li>
        ))}
      </ul>
      {vpn.nodes.length === 0 && !vpn.message && <p className="sideempty">{vpn.state === "off" ? "Connect to list the tailnet's PCs." : "No nodes yet."}</p>}
    </div>
  );
}

/** The list filtered by a search text (name, case-insensitive substring) and a tag. */
export function filterSessions(list: readonly Session[], search: string, tag: string | null): Session[] {
  const q = search.trim().toLowerCase();
  return list.filter((s) => (!q || s.name.toLowerCase().includes(q)) && (!tag || s.tags.includes(tag)));
}

/** Every tag in use, sorted. */
export const tagsOf = (list: readonly Session[]): string[] => [...new Set(list.flatMap((s) => s.tags))].sort((a, b) => a.localeCompare(b));

function RenameBox({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(name);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="rename"
      type="text"
      aria-label="Session name"
      value={value}
      autoFocus
      maxLength={200}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(value);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={() => finish(value)}
    />
  );
}

function RowMenu({ s, onClose, onRename, onUpdate, onExport, onCopyMarkdown }: { s: Session; onClose: () => void; onRename: () => void; onUpdate: (patch: SessionPatch) => void; onExport?: () => void; onCopyMarkdown?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);
  const item = (label: string, run: () => void, disabled = false) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        onClose();
        run();
      }}
    >
      {label}
    </button>
  );
  return (
    <div
      className="rowmenu"
      role="menu"
      aria-label={`Options for ${s.name}`}
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
          const i = items.indexOf(document.activeElement as HTMLElement);
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        }
      }}
    >
      {item("Rename", onRename)}
      {item(s.pinned ? "Unpin" : "Pin", () => onUpdate({ pinned: !s.pinned }))}
      {SESSION_STATES.map((st) => item(`Mark ${st}`, () => onUpdate({ state: st }), s.state === st))}
      {onExport && item("Export zip", onExport)}
      {onCopyMarkdown && item("Copy as Markdown", onCopyMarkdown)}
    </div>
  );
}

const NO_VPN: VpnSnapshot = { state: "off", self: null, nodes: [] };

export function Sidebar({ onAppearance, onSettings, sessions = [], activeSession = null, onNewSession, onOpenSession, onUpdateSession, onExportSession, problem, vpn = NO_VPN, onConnect, onDisconnect, resumable, onResume, onCopyMarkdown, onOpenPort, onNewVnc, chats, builds }: SidebarProps) {
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const tags = useMemo(() => tagsOf(sessions), [sessions]);
  const activeTag = tag && tags.includes(tag) ? tag : null;
  const shown = filterSessions(sessions, search, activeTag);
  return (
    <aside className="side" aria-label="Sessions" data-testid="sidebar">
      <div className="sidehead">
        <ShatterMark size={22} />
        <span className="word">Sessions</span>
      </div>
      <div className="sidetools">
        <button type="button" className="btn" onClick={onNewSession} disabled={!onNewSession}>
          <Icon name="plus" />
          New session
        </button>
        <div className="porttools">
          <button type="button" className="btn" onClick={onOpenPort} disabled={!onOpenPort} title={onOpenPort ? undefined : "Open a session first: a port opens in the session in front."}>
            <Icon name="globe" />
            Open port
          </button>
          <button type="button" className="btn" onClick={onNewVnc} disabled={!onNewVnc} title={onNewVnc ? undefined : "Open a session first: a VNC view opens in the session in front."}>
            <Icon name="monitor" />
            New VNC session
          </button>
        </div>
        <label className="search">
          <Icon name="search" size={14} />
          <input type="search" aria-label="Search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {tags.length > 0 && (
          <div className="tags" role="group" aria-label="Tags">
            {tags.map((t) => (
              <button key={t} type="button" className="chip" aria-pressed={activeTag === t} onClick={() => setTag(activeTag === t ? null : t)}>
                {t}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="scroll">
        <Nodes vpn={vpn} onConnect={onConnect} onDisconnect={onDisconnect} />
        {chats}
        {builds}
        <div className="sec">
          <span className="label" id="sessions-head">
            Recent sessions
          </span>
        </div>
        {problem && (
          <p className="sideempty" role="alert">
            {problem}
          </p>
        )}
        <ul className="sessions" role="list" aria-label="Sessions">
          {shown.map((s) => {
            const sample = s.tags.includes(SAMPLE_TAG);
            return (
              <li key={s.id} className={`srow${s.id === activeSession ? " on" : ""}`}>
                {renaming === s.id ? (
                  <RenameBox
                    name={s.name}
                    onDone={(name) => {
                      setRenaming(null);
                      if (name !== null && name.trim() && name.trim() !== s.name) onUpdateSession?.(s.id, { name: name.trim() });
                    }}
                  />
                ) : (
                  <button type="button" className="sopen" aria-current={s.id === activeSession ? "page" : undefined} title={s.name} onClick={() => onOpenSession?.(s.id)}>
                    {s.name}
                  </button>
                )}
                {onResume && resumable?.has(s.id) && (
                  <button type="button" className="btn small sresume" aria-label={`Resume ${s.name}`} title="Resume: open the session's first shortcut" onClick={() => onResume(s.id)}>
                    Resume
                  </button>
                )}
                <span className="smeta">
                  {s.pinned && <Icon name="pin" size={12} title="Pinned" />}
                  {sample && <span className="badge">sample</span>}
                  <span className={`badge state-${s.state}`}>{s.state}</span>
                </span>
                <button
                  type="button"
                  className="sopts"
                  aria-label={`Options for ${s.name}`}
                  title="Options"
                  aria-haspopup="menu"
                  aria-expanded={menu === s.id}
                  onClick={() => setMenu((m) => (m === s.id ? null : s.id))}
                >
                  <Icon name="ellipsis" size={14} />
                </button>
                {menu === s.id && (
                  <RowMenu
                    s={s}
                    onClose={() => setMenu(null)}
                    onRename={() => setRenaming(s.id)}
                    onUpdate={(patch) => onUpdateSession?.(s.id, patch)}
                    onExport={onExportSession ? () => onExportSession(s.id) : undefined}
                    onCopyMarkdown={onCopyMarkdown ? () => onCopyMarkdown(s.id) : undefined}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {sessions.length === 0 && !problem && <p className="sideempty">No sessions yet. New session starts one.</p>}
        {sessions.length > 0 && shown.length === 0 && <p className="sideempty">No session matches.</p>}
      </div>
      <div className="foot">
        <button type="button" className="btn ghost" onClick={onAppearance}>
          <Icon name="palette" />
          Appearance
        </button>
        <span className="grow" />
        <button type="button" className="btn ghost icon" title="Settings" aria-label="Settings" onClick={onSettings}>
          <Icon name="settings" />
        </button>
      </div>
    </aside>
  );
}
