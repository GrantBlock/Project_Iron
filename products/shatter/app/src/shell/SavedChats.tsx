// T10: the Saved chats region of the left panel (D25, D26) and the Save chat dialog.
//   Region "Saved chats": Save chat (disabled with no session in front), then the list "Saved chats" of the session
//   in front (pinned first, then newest first). Each row: the label as a button (Open: the VNC session to node:port,
//   then the Shatter helper request), "Claude Code" / "Agent Chat", node:port, and "Options for <label>" (Rename, Pin /
//   Unpin, Delete). A note under the list says what the last Open did (role="status") or why it was refused (alert).
//   Save chat: Name, Type, Node and port (a bare node takes the first of Settings → VNC ports, else 5900), Chat
//   reference; a bad value shows its reason (role="alert") and saves nothing.
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ds";
import { CHAT_KIND_LABEL, CHAT_KINDS, type ChatKind, type SavedChat } from "../native/savedChat";
import type { ChatInput } from "./savedChats";

export interface ChatNote {
  tone: "status" | "alert";
  text: string;
}

export interface SavedChatsRegionProps {
  /** The session in front's chats in list order. */
  chats: readonly SavedChat[];
  /** Absent = disabled (no session in front). */
  onSave?: () => void;
  onOpen(chat: SavedChat): void;
  onRename(chat: SavedChat, label: string): void;
  onPin(chat: SavedChat, pinned: boolean): void;
  onDelete(chat: SavedChat): void;
  note: ChatNote | null;
}

function ChatMenu({ chat, onClose, onRename, onPin, onDelete }: { chat: SavedChat; onClose: () => void; onRename: () => void; onPin: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);
  const item = (label: string, run: () => void) => (
    <button
      type="button"
      role="menuitem"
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
      aria-label={`Options for ${chat.label}`}
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
          const i = items.indexOf(document.activeElement as HTMLElement);
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        }
      }}
    >
      {item("Rename", onRename)}
      {item(chat.pinned ? "Unpin" : "Pin", onPin)}
      {item("Delete", onDelete)}
    </div>
  );
}

function ChatRename({ label, onDone }: { label: string; onDone: (label: string | null) => void }) {
  const [value, setValue] = useState(label);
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
      aria-label="Chat name"
      value={value}
      autoFocus
      maxLength={120}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(value);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={() => finish(value)}
    />
  );
}

export function SavedChatsRegion({ chats, onSave, onOpen, onRename, onPin, onDelete, note }: SavedChatsRegionProps) {
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  return (
    <section className="chatsec" aria-label="Saved chats">
      <div className="sec">
        <span className="label">Saved chats {chats.length > 0 && <span className="count">{String(chats.length).padStart(2, "0")}</span>}</span>
        <button type="button" className="btn small" onClick={onSave} disabled={!onSave} title={onSave ? undefined : "Open a session first: a chat is saved in the session in front."}>
          <Icon name="plus" size={14} />
          Save chat
        </button>
      </div>
      <ul className="sessions chats" role="list" aria-label="Saved chats">
        {chats.map((c) => (
          <li key={c.id} className="srow chatrow">
            {renaming === c.id ? (
              <ChatRename
                label={c.label}
                onDone={(label) => {
                  setRenaming(null);
                  if (label !== null && label.trim() && label.trim() !== c.label) onRename(c, label.trim());
                }}
              />
            ) : (
              <button type="button" className="sopen" title={`Open ${c.label}: the VNC session to ${c.node}:${c.port}`} onClick={() => onOpen(c)}>
                {c.label}
              </button>
            )}
            <span className="smeta">
              {c.pinned && <Icon name="pin" size={12} title="Pinned" />}
              <span className="badge">{CHAT_KIND_LABEL[c.kind]}</span>
              <span className="mono chattarget">{`${c.node}:${c.port}`}</span>
            </span>
            <button type="button" className="sopts" aria-label={`Options for ${c.label}`} title="Options" aria-haspopup="menu" aria-expanded={menu === c.id} onClick={() => setMenu((m) => (m === c.id ? null : c.id))}>
              <Icon name="ellipsis" size={14} />
            </button>
            {menu === c.id && <ChatMenu chat={c} onClose={() => setMenu(null)} onRename={() => setRenaming(c.id)} onPin={() => onPin(c, !c.pinned)} onDelete={() => onDelete(c)} />}
          </li>
        ))}
      </ul>
      {chats.length === 0 && <p className="sideempty">{onSave ? "No saved chats in this session." : "Open a session to see its saved chats."}</p>}
      {note && (
        <p className="sideempty chatnote" role={note.tone}>
          {note.text}
        </p>
      )}
    </section>
  );
}

export interface SaveChatDialogProps {
  defaultPort: number;
  /** Checks and saves; resolves with the reason when it was refused, else null (the dialog closes). */
  onSave(input: ChatInput): Promise<string | null>;
  onClose(): void;
}

export function SaveChatDialog({ defaultPort, onSave, onClose }: SaveChatDialogProps) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ChatKind>("claude-code");
  const [nodePort, setNodePort] = useState("");
  const [chatRef, setChatRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog card portdialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sc-chat-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void onSave({ name, kind, nodePort, chatRef }).then(setError);
        }}
      >
        <h3 id="sc-chat-title">Save chat</h3>
        <label className="field">
          <span className="hint">Name</span>
          <input ref={first} type="text" aria-label="Name" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="hint">Type</span>
          <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as ChatKind)}>
            {CHAT_KINDS.map((k) => (
              <option key={k} value={k}>
                {CHAT_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="hint">Node and port, like pc-2:5900 (a node of your tailnet; a node alone uses port {defaultPort})</span>
          <input type="text" aria-label="Node and port" placeholder="node:port" value={nodePort} onChange={(e) => setNodePort(e.target.value)} />
        </label>
        <label className="field">
          <span className="hint">{kind === "claude-code" ? "Chat reference: the session link, https://claude.ai/code/… or https://claude.ai/chat/…" : "Chat reference: the Agent Chat chat id"}</span>
          <input type="text" aria-label="Chat reference" className="mono" value={chatRef} onChange={(e) => setChatRef(e.target.value)} />
        </label>
        {error && (
          <span className="hint scerror" role="alert">
            {error}
          </span>
        )}
        <span className="inrow wrap">
          <button type="submit" className="btn primary">
            <Icon name="save" />
            Save
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </span>
      </form>
    </div>
  );
}
