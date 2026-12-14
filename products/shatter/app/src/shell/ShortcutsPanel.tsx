// T7: the session tab's Shortcuts region (D2, improvement 14): the session's source shortcuts in saved order, each
// opened by its label (web → the viewing area; folder, app, claude-code → outside the app), with Edit and Delete, the
// Add shortcut / Edit shortcut dialog (the path checks of src/native/shortcuts/paths.ts refuse a bad target with the
// reason) and the health check (a web or vnc shortcut on a tailnet node shows the node's online or offline state).
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ds";
import { buildShortcut, newShortcutId, SHORTCUT_TYPE_LABEL, SHORTCUT_TYPES, type Shortcut, type ShortcutHealth, type ShortcutType } from "../native/shortcut";

const TYPE_ICON: Record<ShortcutType, string> = { web: "globe", vnc: "server", "claude-code": "message-square", folder: "folder", app: "package" };
const PLACEHOLDER: Record<ShortcutType, string> = {
  web: "http://[pc-1]:8080/",
  vnc: "[pc-1]:5900",
  "claude-code": "[Claude Code project folder]",
  folder: "[folder]",
  app: "[app .exe or .lnk]",
};

export interface ShortcutsPanelProps {
  shortcuts: readonly Shortcut[];
  health: (s: Shortcut) => ShortcutHealth;
  /** The id of the shortcut shown in the viewing area, or null. */
  showing: string | null;
  onOpen: (s: Shortcut) => void;
  /** Save the whole list; resolves false (and the dialog stays open) when it was refused. */
  onSave: (list: Shortcut[]) => Promise<boolean>;
}

export function ShortcutsPanel({ shortcuts, health, showing, onOpen, onSave }: ShortcutsPanelProps) {
  const [editing, setEditing] = useState<Shortcut | "new" | null>(null);
  return (
    <section className="card shortcuts" role="region" aria-labelledby="sc-title">
      <span className="inrow">
        <h3 id="sc-title">
          <Icon name="external-link" size={14} />
          Shortcuts
        </h3>
        <span className="grow" />
        <button type="button" className="btn small" onClick={() => setEditing("new")}>
          <Icon name="plus" />
          Add shortcut
        </button>
      </span>
      <ul className="cliplist sclist" role="list" aria-label="Shortcuts">
        {shortcuts.map((s) => {
          const h = health(s);
          return (
            <li key={s.id} className="clipitem scitem" data-health={h} data-showing={showing === s.id ? "true" : undefined}>
              <Icon name={TYPE_ICON[s.type]} size={14} />
              <button type="button" className="scopen" title={s.target} onClick={() => onOpen(s)}>
                {s.label}
              </button>
              <button type="button" className="rowbtn" aria-label={`Edit ${s.label}`} title="Edit" onClick={() => setEditing(s)}>
                <Icon name="pencil" size={14} />
              </button>
              <button type="button" className="rowbtn" aria-label={`Delete ${s.label}`} title="Delete" onClick={() => void onSave(shortcuts.filter((x) => x.id !== s.id))}>
                <Icon name="x" size={14} />
              </button>
              <span className="cm">
                <span className="origin">{SHORTCUT_TYPE_LABEL[s.type]}</span>
                {h !== "unknown" && <span className={`schealth ${h}`}>· {h}</span>}
                <span className="mono sctarget">· {s.target}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {!shortcuts.length && <span className="hint">No shortcuts yet. Add a web page, VNC screen, Claude Code project, folder or app for this session.</span>}
      {editing && (
        <ShortcutDialog
          shortcut={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            const id = editing === "new" ? newShortcutId() : editing.id;
            const built = buildShortcut(input, id);
            const list = editing === "new" ? [...shortcuts, built] : shortcuts.map((x) => (x.id === id ? built : x));
            if (await onSave(list)) setEditing(null);
          }}
        />
      )}
    </section>
  );
}

function ShortcutDialog({ shortcut, onClose, onSave }: { shortcut: Shortcut | null; onClose: () => void; onSave: (input: { label: string; type: ShortcutType; target: string }) => Promise<void> }) {
  const [label, setLabel] = useState(shortcut?.label ?? "");
  const [type, setType] = useState<ShortcutType>(shortcut?.type ?? "web");
  const [target, setTarget] = useState(shortcut?.target ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const title = shortcut ? "Edit shortcut" : "Add shortcut";
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave({ label, type, target });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scd-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h3 id="scd-title">{title}</h3>
        <label className="field">
          <span className="hint">Label</span>
          <input ref={first} type="text" aria-label="Label" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label className="field">
          <span className="hint">Type</span>
          <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as ShortcutType)}>
            {SHORTCUT_TYPES.map((t) => (
              <option key={t} value={t}>
                {SHORTCUT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="hint">Target</span>
          <input type="text" aria-label="Target" placeholder={PLACEHOLDER[type]} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        {error && (
          <span className="hint scerror" role="alert">
            {error}
          </span>
        )}
        <span className="inrow wrap">
          <button type="submit" className="btn primary" disabled={busy}>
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
