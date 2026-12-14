// SPDX-License-Identifier: AGPL-3.0-only
// T14: the Settings view in the viewing area (test/T14-CONTRACT.md "The Settings view"): seven sections, a draft that nothing reads
// until Save (A: no live preview), One Save through the controller, Cancel that throws the draft away and stays. Libraries change at
// once through `platform.libraryAdmin` (the T3 API) and are not part of a Save (A). The Claude key field is cleared on every open and
// after every accepted Save; the key is never shown again.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { LibraryRecord, Platform } from "../platform/types";
import { AURA_GROUNDS, groundName } from "../shell/prefs";
import type { SettingsController } from "./controller";
import { FONT_MAX, FONT_MIN, copySettings, type Settings, type SettingsError, type ThemeMode } from "./schema";

interface Props {
  ctl: SettingsController;
  platform: Platform;
  onClose: () => void;
  /** A library was added, removed or renamed: the sidebar and `state().libraries` follow. */
  onLibrariesChanged: () => void;
}

const THEMES: { mode: ThemeMode; name: string }[] = [
  { mode: "system", name: "System" },
  { mode: "light", name: "Light" },
  { mode: "dark", name: "Dark" },
  { mode: "aura", name: "Aura" },
];
const PEN_TOOLS = [
  ["pen", "Pen"],
  ["highlighter", "Highlighter"],
  ["eraser", "Eraser"],
  ["lasso", "Lasso"],
] as const;

/** A library error in words (the main process puts the T3 code first). */
function libraryWords(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/^not-found/.test(m)) return "That folder does not exist.";
  if (/^duplicate/.test(m)) return "That folder is already a library.";
  if (/^invalid/.test(m) || /ZodError|too_small|too_big/.test(m)) return "Enter a folder and a name of 1 to 80 characters.";
  return `That did not work: ${m}`;
}
const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";

function Section({ id, title, children, hint }: { id: string; title: string; children: ReactNode; hint?: string }) {
  return (
    <section className="settings-section" data-testid={`settings-section-${id}`} aria-labelledby={`settings-h-${id}`}>
      <h2 id={`settings-h-${id}`}>{title}</h2>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}

function LibraryRow({ lib, onRename, onRemove }: { lib: LibraryRecord; onRename: (name: string) => Promise<string | null>; onRemove: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const commit = async () => {
    if (editing === null) return;
    if (!editing.trim()) return setError("Enter a name.");
    if (editing.trim().length > 80) return setError("A name is at most 80 characters.");
    const err = await onRename(editing);
    if (err) setError(err);
    else {
      setEditing(null);
      setError(null);
    }
  };
  return (
    <li className="lib-row" data-testid="lib-row">
      {editing === null ? (
        <span className="lib-name" data-testid="lib-name">
          {lib.name}
        </span>
      ) : (
        <input
          className="settings-input lib-rename-input"
          data-testid="lib-rename-input"
          aria-label={`New name for ${lib.name}`}
          value={editing}
          autoFocus
          onChange={(e) => {
            setEditing(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setEditing(null);
              setError(null);
            }
          }}
        />
      )}
      <span className="lib-scope" data-testid="lib-scope">
        {lib.scope === "local" ? "Local" : "Shared"}
      </span>
      <span className="lib-root hint" title={lib.root}>
        {lib.root}
      </span>
      <span className="grow" />
      {editing === null && (
        <>
          <button type="button" className="ctl" data-testid="lib-rename" onClick={() => setEditing(lib.name)}>
            Rename
          </button>
          <button type="button" className="ctl" data-testid="lib-remove" onClick={() => setAsking(true)}>
            Remove
          </button>
        </>
      )}
      {error && (
        <span className="settings-field-error" data-testid="lib-rename-error" role="alert">
          {error}
        </span>
      )}
      {asking && (
        <div className="lib-remove-ask" role="alertdialog" aria-label={`Remove ${lib.name}`}>
          <span data-testid="lib-remove-text">Remove “{lib.name}” from this device? Its files stay on disk.</span>
          <button
            type="button"
            className="ctl danger"
            data-testid="lib-remove-confirm"
            onClick={() => {
              setAsking(false);
              void onRemove();
            }}
          >
            Remove
          </button>
          <button type="button" className="ctl" data-testid="lib-remove-cancel" onClick={() => setAsking(false)}>
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}

export function SettingsView({ ctl, platform, onClose, onLibrariesChanged }: Props) {
  const [draft, setDraft] = useState<Settings>(() => copySettings(ctl.saved));
  const [key, setKeyState] = useState("");
  // The key field is uncontrolled, so the key never becomes a `value` attribute in the page's HTML.
  const keyField = useRef<HTMLInputElement>(null);
  const setKey = (k: string) => {
    setKeyState(k);
    if (k === "" && keyField.current) keyField.current.value = "";
  };
  const [removeKey, setRemoveKey] = useState(false);
  const [errors, setErrors] = useState<SettingsError[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pairStatus, setPairStatus] = useState("Not paired. Pairing this device comes with Netting core.");
  const [libs, setLibs] = useState<LibraryRecord[]>([]);
  const [libError, setLibError] = useState<string | null>(null);
  const [addPath, setAddPath] = useState("");
  const [addName, setAddName] = useState("");

  // Review r1 nit 3 and must-fix 1: the saved settings changed under the open view. A load that lifted the read-only state replaces the
  // whole draft (it was drawn from the defaults); any other change (the Appearance theme) is taken for each part the draft has not
  // touched, so a Save never writes an older value back.
  const seen = useRef({ saved: ctl.saved, loadSeq: ctl.loadSeq });
  useEffect(() => {
    const was = seen.current;
    if (was.saved === ctl.saved && was.loadSeq === ctl.loadSeq) return;
    seen.current = { saved: ctl.saved, loadSeq: ctl.loadSeq };
    if (was.loadSeq !== ctl.loadSeq) {
      setDraft(copySettings(ctl.saved));
      setErrors(null);
      setSaved(false);
      return;
    }
    setDraft((d) => {
      const n = copySettings(d);
      const next = copySettings(ctl.saved);
      for (const k of Object.keys(next) as (keyof Settings)[]) if (JSON.stringify(d[k]) === JSON.stringify(was.saved[k])) (n as unknown as Record<string, unknown>)[k] = next[k];
      return n;
    });
  }, [ctl.saved, ctl.loadSeq]);

  const refreshLibs = useCallback(async () => {
    try {
      setLibs(await platform.libraryAdmin.list());
    } catch (e) {
      setLibError(libraryWords(e));
    }
  }, [platform]);
  useEffect(() => void refreshLibs(), [refreshLibs]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(ctl.saved) || key !== "" || removeKey;
  const edit = (fn: (d: Settings) => void) => {
    setDraft((d) => {
      const n = copySettings(d);
      fn(n);
      return n;
    });
    setSaved(false);
  };

  const save = async () => {
    if (ctl.readOnly) return;
    setBusy(true);
    try {
      const input: { settings: Settings; claudeKey?: string | null } = { settings: draft };
      if (key !== "") input.claudeKey = key;
      else if (removeKey) input.claudeKey = null;
      const r = await ctl.save(input);
      if (r.ok) {
        setDraft(copySettings(r.settings));
        setKey("");
        setRemoveKey(false);
        setErrors(null);
        setSaved(true);
      } else {
        setErrors(r.errors);
        setSaved(false);
      }
    } catch (e) {
      setErrors([{ field: "settings", message: `Settings could not be saved: ${e instanceof Error ? e.message : String(e)}` }]);
      setSaved(false);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    setDraft(copySettings(ctl.saved));
    setKey("");
    setRemoveKey(false);
    setErrors(null);
    setSaved(false);
  };

  const libChange = async (fn: () => Promise<unknown>): Promise<string | null> => {
    try {
      await fn();
      setLibError(null);
      await refreshLibs();
      onLibrariesChanged();
      return null;
    } catch (e) {
      return libraryWords(e);
    }
  };
  const add = async (scope: "local" | "shared") => {
    const root = addPath.trim();
    if (!root) return setLibError("Enter a folder.");
    const name = addName.trim() || baseName(root);
    const err = await libChange(() => platform.libraryAdmin.add({ name, root, scope }));
    if (err) setLibError(err);
    else {
      setAddPath("");
      setAddName("");
    }
  };
  const browse = async () => {
    try {
      const p = await platform.libraryAdmin.pick();
      if (p) setAddPath(p);
    } catch (e) {
      setLibError(libraryWords(e));
    }
  };

  const fieldError = (field: string) => errors?.find((e) => e.field === field)?.message;

  return (
    <div className="settings-view" data-testid="settings-view" role="region" aria-label="Settings">
      <div className="settings-head">
        <h1>Settings</h1>
        <span className="hint">This device only. Nothing here is synced.</span>
        <span className="grow" />
        <button type="button" className="ctl" data-testid="settings-close" onClick={onClose}>
          Close
        </button>
      </div>
      {ctl.readOnly && (
        <div className="settings-readonly" data-testid="settings-readonly" role="alert">
          <span>Settings could not be read, so nothing is saved until they can be. Distill tries again by itself.</span>
          <span className="grow" />
          <button type="button" className="ctl" data-testid="settings-retry" onClick={() => void ctl.reload()}>
            Try again
          </button>
        </div>
      )}
      <div className="settings-body">
        <Section id="libraries" title="Libraries" hint="A change here applies at once; Save is not needed.">
          <ul className="lib-rows">
            {libs.map((l) => (
              <LibraryRow key={l.id} lib={l} onRename={(n) => libChange(() => platform.libraryAdmin.rename(l.id, n.trim()))} onRemove={async () => void (await libChange(() => platform.libraryAdmin.remove(l.id)).then((e) => e && setLibError(e)))} />
            ))}
          </ul>
          <div className="settings-row lib-add">
            <input className="settings-input grow" data-testid="lib-add-path" aria-label="Folder" placeholder="Folder (a Shared library: its path on the host)" value={addPath} onChange={(e) => setAddPath(e.target.value)} />
            <button type="button" className="ctl" data-testid="lib-browse" onClick={() => void browse()}>
              Browse…
            </button>
            <input className="settings-input" data-testid="lib-add-name" aria-label="Display name" placeholder="Display name" value={addName} onChange={(e) => setAddName(e.target.value)} />
            <button type="button" className="ctl" data-testid="lib-add-local" onClick={() => void add("local")}>
              Add Local
            </button>
            <button type="button" className="ctl" data-testid="lib-add-shared" onClick={() => void add("shared")}>
              Add Shared
            </button>
          </div>
          {libError && (
            <p className="settings-field-error" data-testid="lib-add-error" role="alert">
              {libError}
            </p>
          )}
        </Section>

        <Section id="scope" title="Default scope" hint="Where a new note goes when nothing is selected in the sidebar.">
          <div className="settings-row" role="radiogroup" aria-label="Default scope">
            {(["shared", "local"] as const).map((v) => (
              <label key={v} className="settings-choice">
                <input type="radio" name="settings-scope" data-testid={`scope-${v}`} checked={draft.defaultScope === v} onChange={() => edit((d) => void (d.defaultScope = v))} />
                {v === "shared" ? "Shared" : "Local"}
              </label>
            ))}
          </div>
        </Section>

        <Section id="netting" title="Netting host" hint="Stored on this device only; the connection itself comes with Netting core.">
          <label className="settings-field">
            <span>Host address</span>
            <input className="settings-input" data-testid="setting-netting-host" placeholder="[netting-host]" spellCheck={false} value={draft.netting.host} onChange={(e) => edit((d) => void (d.netting.host = e.target.value))} />
          </label>
          {fieldError("netting.host") && <span className="settings-field-error">{fieldError("netting.host")}</span>}
          <div className="settings-row">
            <button type="button" className="ctl" data-testid="setting-pair" onClick={() => setPairStatus("Pairing needs Netting core, which is not part of this version. Nothing was stored.")}>
              Pair this device
            </button>
            <span className="hint" data-testid="setting-pair-status" role="status">
              {pairStatus}
            </span>
          </div>
        </Section>

        <Section id="claude" title="Claude connection" hint="Optional, for offline use. The key goes to the OS credential store only, never into a settings file.">
          <label className="settings-choice">
            <input type="checkbox" data-testid="setting-claude-enabled" checked={draft.claudeConnection.enabled} onChange={(e) => edit((d) => void (d.claudeConnection.enabled = e.target.checked))} />
            Use a Claude connection on this device
          </label>
          <label className="settings-field">
            <span>Claude key</span>
            <input
              className="settings-input"
              data-testid="setting-claude-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={ctl.keySet ? "Type a new key to replace the stored one" : "Paste a key"}
              ref={keyField}
              defaultValue=""
              onChange={(e) => {
                setKeyState(e.target.value);
                setRemoveKey(false);
                setSaved(false);
              }}
            />
          </label>
          <div className="settings-row">
            <span className="hint" data-testid="setting-claude-key-status">
              {ctl.keySet ? (removeKey ? "Key stored in the OS credential store · removed on Save" : "Key stored in the OS credential store") : "No key stored"}
              {draft.claudeConnection.enabled && !ctl.keySet && !key ? " · the connection needs a key" : ""}
            </span>
            {ctl.keySet && (
              <button
                type="button"
                className="ctl"
                data-testid="setting-claude-key-remove"
                onClick={() => {
                  setRemoveKey(true);
                  setKey("");
                  setSaved(false);
                }}
              >
                Remove key
              </button>
            )}
          </div>
        </Section>

        <Section id="editor" title="Editor">
          <label className="settings-field">
            <span>Font size (px)</span>
            <input
              className="settings-input narrow"
              data-testid="setting-font-size"
              type="number"
              min={FONT_MIN}
              max={FONT_MAX}
              step={1}
              value={Number.isFinite(draft.editor.fontSize) ? String(draft.editor.fontSize) : ""}
              onChange={(e) => edit((d) => void (d.editor.fontSize = e.target.value === "" ? NaN : Number(e.target.value)))}
            />
          </label>
          <label className="settings-field">
            <span>Line width</span>
            <select className="settings-input" data-testid="setting-line-width" value={draft.editor.lineWidth} onChange={(e) => edit((d) => void (d.editor.lineWidth = e.target.value as Settings["editor"]["lineWidth"]))}>
              <option value="narrow">Narrow</option>
              <option value="normal">Normal</option>
              <option value="wide">Wide</option>
            </select>
          </label>
          <label className="settings-choice">
            <input type="checkbox" data-testid="setting-source-default" checked={draft.editor.sourceByDefault} onChange={(e) => edit((d) => void (d.editor.sourceByDefault = e.target.checked))} />
            Open notes in Source view
          </label>
          <label className="settings-choice">
            <input type="checkbox" data-testid="setting-spellcheck" checked={draft.editor.spellcheck} onChange={(e) => edit((d) => void (d.editor.spellcheck = e.target.checked))} />
            Spell check
          </label>
        </Section>

        <Section id="pen" title="Pen" hint="Used by the pen when it arrives.">
          <label className="settings-field">
            <span>Default tool</span>
            <select className="settings-input" data-testid="setting-pen-tool" value={draft.pen.defaultTool} onChange={(e) => edit((d) => void (d.pen.defaultTool = e.target.value as Settings["pen"]["defaultTool"]))}>
              {PEN_TOOLS.map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="settings-choice">
            <input type="checkbox" data-testid="setting-pen-pressure" checked={draft.pen.pressure} onChange={(e) => edit((d) => void (d.pen.pressure = e.target.checked))} />
            Pressure
          </label>
        </Section>

        <Section id="theme" title="Theme">
          <div className="settings-row" role="radiogroup" aria-label="Theme">
            {THEMES.map((t) => (
              <label key={t.mode} className="settings-choice">
                <input type="radio" name="settings-theme" data-testid={`theme-${t.mode}`} checked={draft.theme.mode === t.mode} onChange={() => edit((d) => void (d.theme.mode = t.mode))} />
                {t.name}
              </label>
            ))}
          </div>
          <label className="settings-field">
            <span>Aura ground</span>
            <select className="settings-input" data-testid="setting-aura" value={draft.theme.aura} onChange={(e) => edit((d) => void (d.theme.aura = e.target.value as Settings["theme"]["aura"]))}>
              {AURA_GROUNDS.map((g) => (
                <option key={g} value={g}>
                  {groundName(g)}
                </option>
              ))}
            </select>
          </label>
        </Section>
      </div>
      <div className="settings-foot">
        {errors && (
          <div className="settings-error" data-testid="settings-error" role="alert">
            <strong>Nothing was saved.</strong>
            <ul>
              {errors.map((e) => (
                <li key={e.field} data-testid="settings-error-item" data-field={e.field}>
                  {e.message}
                </li>
              ))}
            </ul>
          </div>
        )}
        {saved && !dirty && (
          <span className="settings-saved" data-testid="settings-saved" role="status">
            Settings saved
          </span>
        )}
        <span className="grow" />
        <button type="button" className="ctl" data-testid="settings-cancel" onClick={cancel}>
          Cancel
        </button>
        <button type="button" className="ctl primary" data-testid="settings-save" disabled={!dirty || busy || ctl.readOnly} onClick={() => void save()}>
          Save
        </button>
      </div>
    </div>
  );
}
