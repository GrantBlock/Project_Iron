// The pieces of the Shatter shell (T1), copied and cut down from the Collide shell's parts.tsx: the tab bar, the empty
// session area (the splash with the mark), the Settings tab (card frame of design/screens/Settings: This computer,
// Appearance, About) and the toasts.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, ShatterMark } from "../ds";
import type { CollideFoldersState, RuntimeStatus } from "../native/bridge";
import { checkClaudePath, checkNettingHost, type FragSettings } from "../frag/settings";
import type { Session } from "../native/session";
import { checkHeadscaleUrl, HEADSCALE_HINT } from "../native/headscale";
import { AURA_GROUNDS, CLIP_COUNT_RANGE, DEFAULT_CLIP_PREFS, DEFAULT_HANDOFF_PREFS, DEFAULT_PORT, DEFAULT_REMOTE_PREFS, THEMES, validPort, type AuraGround, type ClipPrefs, type HandoffPrefs, type RemotePrefs, type Settings, type Theme } from "./prefs";
import { DEFAULT_VNC_PORT, parsePorts } from "../native/vnc/target";
import { formatSavedPorts, parseSavedPorts } from "../native/ports/parse";
import type { Tab, TabKind } from "./tabs";

const TAB_ICON: Record<TabKind, string> = { session: "folder", settings: "settings" };

/** Tabs in the header: × or a middle click closes. */
export function TabBar({ tabs, active, onActivate, onClose }: { tabs: readonly Tab[]; active: string | null; onActivate: (id: string) => void; onClose: (id: string) => void }) {
  if (tabs.length === 0) return null;
  return (
    <div className="tabbar" role="tablist" aria-label="Open tabs">
      {tabs.map((t) => (
        <div
          key={t.id}
          className={`tab${t.id === active ? " on" : ""}`}
          role="tab"
          aria-selected={t.id === active}
          tabIndex={t.id === active ? 0 : -1}
          title={t.title}
          onClick={() => onActivate(t.id)}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) onActivate(t.id);
          }}
          onMouseDown={(e) => {
            if (e.button === 1) e.preventDefault();
          }}
          onAuxClick={(e) => {
            if (e.button === 1) onClose(t.id);
          }}
        >
          <Icon name={TAB_ICON[t.kind]} size={14} />
          <span className="tn">{t.title}</span>
          <button
            type="button"
            className="tx"
            aria-label={`Close ${t.title}`}
            title="Close"
            onClick={(e) => {
              e.stopPropagation();
              onClose(t.id);
            }}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** The viewing area with no tab in front: the empty session area, with the mark (the splash of T1). */
export function EmptyArea() {
  return (
    <div className="blank" data-testid="empty-area">
      <div className="in">
        <span className="markwrap">
          <ShatterMark size={56} />
        </span>
        <b>No session open</b>
        <span>Sessions open here in tabs. Their Clipboard and Copies show in the right panel.</span>
      </div>
    </div>
  );
}

const STATE_TEXT: Record<Session["state"], string> = { wip: "Work in progress", usable: "Usable", archived: "Archived" };

/** The viewing area with a session tab in front (T2: the session's facts; nodes, shortcuts and views come with T3–T8;
 *  T6: the Summary region below them, `children`). */
export function SessionArea({ session, onExport, children }: { session: Session; onExport: () => void; children?: ReactNode }) {
  return (
    <div className="sessionview" data-testid="session-area">
      <div className="in sessionfacts">
        <Icon name="folder" size={28} />
        <b>{session.name}</b>
        <span>
          {STATE_TEXT[session.state]}
          {session.pinned ? " · pinned" : ""}
          {session.tags.length ? ` · ${session.tags.join(", ")}` : ""}
        </span>
        <span className="hint">
          Shatter file <code>{session.shatterFile}</code>
        </span>
        <span className="hint">No nodes yet.</span>
        <button type="button" className="btn" onClick={onExport}>
          <Icon name="file-down" />
          Export zip
        </button>
      </div>
      {children}
    </div>
  );
}

const THEME_NAME: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark", aura: "Aura" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export interface SettingsTabProps {
  saved: Settings;
  onSave: (s: Settings) => void;
  theme: Theme;
  aura: AuraGround;
  onTheme: (t: Theme) => void;
  onAura: (a: AuraGround) => void;
  onClose: () => void;
  /** A section to bring into view when the tab opens ("appearance"). */
  focus?: string | null;
  /** T2: the desktop app (folder picker, access password). */
  desktop?: boolean;
  /** T2: the host server's state in the desktop app. */
  host?: RuntimeStatus | null;
  onChooseFolder?: (current: string) => Promise<string | null>;
  /** Set (or with "" clear) the access password; it is never shown again. */
  onPassword?: (password: string) => void;
  /** T4: the watched folders (desktop app). */
  folders?: CollideFoldersState | null;
  onSaveFolders?: (folders: string[]) => void;
  /** T5: Settings → Clipboard (clip count per session, storage limit per PC). */
  clipPrefs?: ClipPrefs;
  onSaveClipPrefs?: (p: ClipPrefs) => void;
  /** T6: Grant's inputs for the Claude Code hand-off (same card and Save as the clip fields). */
  handoff?: HandoffPrefs;
  onSaveHandoff?: (p: HandoffPrefs) => void;
  /** T8: Settings → Remote viewing (VNC ports, Control rule), saved with the same Save. */
  remote?: RemotePrefs;
  onSaveRemote?: (p: RemotePrefs) => void;
  /** T9: Settings → Open port → Saved ports (node:port tokens), saved with the same Save. */
  savedPorts?: Record<string, number[]>;
  onSaveSavedPorts?: (p: Record<string, number[]>) => void;
  /** S6: Settings → Frag (desktop only; frag.json per PC), saved with the same Save. null = not loaded. */
  fragSettings?: FragSettings | null;
  onSaveFrag?: (s: FragSettings) => void;
}

/** T5: the Clipboard card's fields, checked: whole numbers, the count 5–15 and the limit at least 1 MB. */
export function checkClipDraft(d: { clipCount: string; storageLimitMB: string }): { countOk: boolean; storageOk: boolean; value: ClipPrefs | null } {
  const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);
  const count = whole(d.clipCount);
  const mb = whole(d.storageLimitMB);
  const countOk = count >= CLIP_COUNT_RANGE.min && count <= CLIP_COUNT_RANGE.max;
  const storageOk = mb >= 1 && mb <= 1024 * 1024;
  return { countOk, storageOk, value: countOk && storageOk ? { clipCount: count, storageLimitMB: mb } : null };
}

/** T4: the folder list typed in Settings, one per line; blank lines dropped. */
export const folderLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** T4: the Collide folders field's starting text: the folders set, else Collide's own folder when found in its settings. */
export const folderFieldText = (f: CollideFoldersState): string => (f.custom.length ? f.custom : f.defaultFound ? [f.defaultFolder] : []).join("\n");

/** T4: Settings → Collide folders (desktop app): the folders whose new markups and .md files go to the host. */
export function FoldersCard({ folders, onSave, onChooseFolder }: { folders: CollideFoldersState; onSave: (list: string[]) => void; onChooseFolder?: (current: string) => Promise<string | null> }) {
  // Grant 2026-12-11: filled in with Collide's own folder when Shatter found it in Collide's settings; otherwise
  // empty, with the default folder as the placeholder.
  const initial = folderFieldText(folders);
  const [text, setText] = useState(initial);
  useEffect(() => setText(folderFieldText(folders)), [folders]);
  const dirty = folderLines(text).join("\n") !== initial;
  return (
    <section className="card" data-section="collide" aria-labelledby="set-collide">
      <h3 id="set-collide">
        <Icon name="folder-open" size={14} />
        Collide folders
      </h3>
      <label className="field">
        <span className="hint">New markups and .md files saved in these folders go to the session in front, on every PC. One folder per line; empty = the default folder.</span>
        <textarea aria-label="Collide folders" rows={3} value={text} placeholder={folders.defaultFound ? undefined : folders.defaultFolder} onChange={(e) => setText(e.target.value)} />
      </label>
      <span className="inrow">
        {onChooseFolder && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              void onChooseFolder(folderLines(text)[0] ?? folders.defaultFolder).then((dir) => {
                if (dir && !folderLines(text).includes(dir)) setText([...folderLines(text), dir].join("\n"));
              });
            }}
          >
            <Icon name="plus" />
            Add folder
          </button>
        )}
        <button type="button" className="btn primary" disabled={!dirty} onClick={() => onSave(folderLines(text))}>
          <Icon name="save" />
          Save folders
        </button>
      </span>
      <span className="hint">
        Watching: <code>{folders.folders.join(", ")}</code>. Read only: Shatter never changes these folders.
      </span>
    </section>
  );
}

export const PORT_ERROR = "The port must be a whole number from 1 to 65535.";
/** The fields of the "This computer" card, checked: the settings to save, or the reason they cannot be saved.
 *  S1: headscaleUrl goes through checkHeadscaleUrl (trimmed; a bad one is refused with the check's error). */
export function checkDraft(d: { mode: Settings["mode"]; port: string; host: string; saveLocation: string; headscaleUrl?: string }): { settings: Settings } | { error: string } {
  const port = validPort(d.port);
  if (port === null) return { error: PORT_ERROR };
  const hs = checkHeadscaleUrl(d.headscaleUrl ?? "");
  if (!hs.ok) return { error: hs.error };
  return { settings: { mode: d.mode, port, host: d.host.trim(), saveLocation: d.saveLocation.trim(), headscaleUrl: hs.value } };
}

/** What the host server is doing, in words (desktop app). */
export function serverText(h: RuntimeStatus): string {
  if (h.mode === "connected") return h.error ?? (h.hasPassword ? "An access password is stored for the Shatter host." : "No access password stored.");
  if (h.server === "listening") return `The Shatter host server listens on port ${h.port}. Connected PCs need the access password.`;
  if (h.server === "no-password") return "The Shatter host server is off until an access password is set.";
  return h.error ?? "The Shatter host server is not running.";
}

const NO_SAVED_PORTS: Record<string, number[]> = {};

/** Settings (design/screens/Settings): This computer (mode, port, host address), Appearance and About. */
export function SettingsTab({ saved, onSave, theme, aura, onTheme, onAura, onClose, focus, desktop = false, host: server = null, onChooseFolder, onPassword, folders = null, onSaveFolders, clipPrefs = DEFAULT_CLIP_PREFS, onSaveClipPrefs, handoff = DEFAULT_HANDOFF_PREFS, onSaveHandoff, remote = DEFAULT_REMOTE_PREFS, onSaveRemote, savedPorts = NO_SAVED_PORTS, onSaveSavedPorts, fragSettings = null, onSaveFrag }: SettingsTabProps) {
  // S6: Settings → Frag. Checked as main checks it (src/frag/settings.ts); a bad Netting host blocks Save.
  const showFrag = desktop && !!fragSettings && !!onSaveFrag;
  const [nettingHost, setNettingHost] = useState(fragSettings?.nettingHost ?? "");
  const [claudePath, setClaudePath] = useState(fragSettings?.claudePath ?? "");
  useEffect(() => {
    setNettingHost(fragSettings?.nettingHost ?? "");
    setClaudePath(fragSettings?.claudePath ?? "");
  }, [fragSettings]);
  const hostCheck = checkNettingHost(nettingHost);
  const pathCheck = checkClaudePath(claudePath);
  const fragValid = hostCheck.ok && pathCheck.ok;
  const fragDirty = showFrag && (nettingHost.trim() !== fragSettings!.nettingHost || claudePath.trim() !== fragSettings!.claudePath);
  const savedStart = formatSavedPorts(savedPorts);
  const [savedText, setSavedText] = useState(savedStart);
  useEffect(() => setSavedText(savedStart), [savedStart]);
  const parsedSaved = parseSavedPorts(savedText);
  const savedDirty = !!onSaveSavedPorts && (parsedSaved === null || formatSavedPorts(parsedSaved) !== savedStart);
  const portsStart = remote.vncPorts.join(", ");
  const [vncPorts, setVncPorts] = useState(portsStart);
  const [controlRule, setControlRule] = useState(remote.controlRule);
  const [uvncFile, setUvncFile] = useState(remote.ultravncSettings);
  useEffect(() => {
    setVncPorts(portsStart);
    setControlRule(remote.controlRule);
    setUvncFile(remote.ultravncSettings);
  }, [remote, portsStart]);
  const parsedPorts = parsePorts(vncPorts);
  const remoteDirty = !!onSaveRemote && ((parsedPorts ?? []).join(", ") !== portsStart || parsedPorts === null || controlRule.trim() !== remote.controlRule || uvncFile.trim() !== remote.ultravncSettings);
  const folderStart = handoff.claudeCodeFolders.join("\n");
  const [ccFolders, setCcFolders] = useState(folderStart);
  const [wording, setWording] = useState(handoff.summaryRequest);
  useEffect(() => {
    setCcFolders(folderStart);
    setWording(handoff.summaryRequest);
  }, [handoff, folderStart]);
  const handoffDraft: HandoffPrefs = { claudeCodeFolders: folderLines(ccFolders), summaryRequest: wording.trim() };
  const handoffDirty = !!onSaveHandoff && (handoffDraft.claudeCodeFolders.join("\n") !== handoff.claudeCodeFolders.join("\n") || handoffDraft.summaryRequest !== handoff.summaryRequest);
  const [mode, setMode] = useState(saved.mode);
  const [port, setPort] = useState(String(saved.port));
  const [host, setHost] = useState(saved.host);
  const [saveLocation, setSaveLocation] = useState(saved.saveLocation);
  const [headscaleUrl, setHeadscaleUrl] = useState(saved.headscaleUrl);
  const [password, setPassword] = useState("");
  const [clipCount, setClipCount] = useState(String(clipPrefs.clipCount));
  const [storageMB, setStorageMB] = useState(String(clipPrefs.storageLimitMB));
  useEffect(() => {
    setClipCount(String(clipPrefs.clipCount));
    setStorageMB(String(clipPrefs.storageLimitMB));
  }, [clipPrefs]);
  const clipCheck = checkClipDraft({ clipCount, storageLimitMB: storageMB });
  const clipDirty = !!onSaveClipPrefs && (clipCount.trim() !== String(clipPrefs.clipCount) || storageMB.trim() !== String(clipPrefs.storageLimitMB));
  // What was saved can change underneath (the desktop app reads settings.json after the tab opened).
  useEffect(() => {
    setMode(saved.mode);
    setPort(String(saved.port));
    setHost(saved.host);
    setSaveLocation(saved.saveLocation);
    setHeadscaleUrl(saved.headscaleUrl);
  }, [saved]);
  const checked = checkDraft({ mode, port, host, saveLocation, headscaleUrl });
  const error = "error" in checked ? checked.error : null;
  const portError = validPort(port) === null ? PORT_ERROR : null;
  // S1: the Headscale server's own error, shown under its field.
  const hsCheck = checkHeadscaleUrl(headscaleUrl);
  const hsError = hsCheck.ok ? null : hsCheck.error;
  const dirty = mode !== saved.mode || port !== String(saved.port) || host.trim() !== saved.host || saveLocation.trim() !== saved.saveLocation || !hsCheck.ok || hsCheck.value !== saved.headscaleUrl;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = focus ? body.current?.querySelector<HTMLElement>(`[data-section="${focus}"]`) : null;
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
  }, [focus]);
  return (
    <div className="setwrap" data-testid="settings">
      <div className="settingsbar">
        <Icon name="settings" />
        <span className="name">Settings</span>
        <span className="grow" />
        <button
          type="button"
          className="btn primary"
          disabled={(!dirty && !clipDirty && !handoffDirty && !remoteDirty && !savedDirty && !fragDirty) || !!error || !clipCheck.value || (fragDirty && !fragValid)}
          onClick={() => {
            if (dirty && "settings" in checked) onSave(checked.settings);
            if (clipDirty && clipCheck.value) onSaveClipPrefs?.(clipCheck.value);
            if (handoffDirty) onSaveHandoff?.(handoffDraft);
            // A bad VNC ports field is not saved (its alert says why); the rest of the card waits for it.
            if (remoteDirty && parsedPorts) onSaveRemote?.({ vncPorts: parsedPorts, controlRule: controlRule.trim(), ultravncSettings: uvncFile.trim() });
            // T9: the same for Saved ports.
            if (savedDirty && parsedSaved) onSaveSavedPorts?.(parsedSaved);
            // S6: Settings → Frag, both values trimmed.
            if (fragDirty && hostCheck.ok && pathCheck.ok) onSaveFrag?.({ nettingHost: hostCheck.value, claudePath: pathCheck.value });
          }}
        >
          Save
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="settings" ref={body}>
        <section className="card" data-section="computer" aria-labelledby="set-computer">
          <h3 id="set-computer">
            <Icon name="server" size={14} />
            This computer
          </h3>
          <label className="radio">
            <input type="radio" name="shatter-mode" checked={mode === "host"} onChange={() => setMode("host")} /> <b>Shatter host</b>
            <span className="hint">keeps the sessions and the communal clipboard; the other PCs connect to it</span>
          </label>
          <label className="radio">
            <input type="radio" name="shatter-mode" checked={mode === "connected"} onChange={() => setMode("connected")} /> <b>Connected PC</b>
            <span className="hint">uses the Shatter host's sessions; its own copies stay on this PC</span>
          </label>
          {mode === "connected" && (
            <label className="field">
              <span className="hint">Host address</span>
              <input type="text" value={host} placeholder="[host-pc]" onChange={(e) => setHost(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span className="hint">Host port (default {DEFAULT_PORT})</span>
            <input type="text" inputMode="numeric" value={port} aria-invalid={!!portError} aria-label="Host port" onChange={(e) => setPort(e.target.value.trim())} />
          </label>
          {portError && (
            <span className="hint" role="alert">
              {portError}
            </span>
          )}
          <label className="field">
            <span className="hint">Headscale server</span>
            <input type="text" aria-label="Headscale server" value={headscaleUrl} placeholder="[headscale-url]" spellCheck={false} autoComplete="off" aria-invalid={!!hsError} aria-describedby={hsError ? "headscale-hint headscale-error" : "headscale-hint"} onChange={(e) => setHeadscaleUrl(e.target.value)} />
            <span className="hint" id="headscale-hint">{HEADSCALE_HINT}</span>
          </label>
          {hsError && (
            <span className="hint" role="alert" id="headscale-error">
              {hsError}
            </span>
          )}
          {desktop && onPassword && (
            <form
              className="field"
              onSubmit={(e) => {
                e.preventDefault();
                if (!password) return;
                onPassword(password);
                setPassword("");
              }}
            >
              <span className="hint">Access password {server?.hasPassword ? "(set; type a new one to change it)" : "(not set)"}</span>
              <span className="inrow">
                <input type="password" autoComplete="new-password" aria-label="Access password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="submit" className="btn" disabled={!password}>
                  <Icon name="key" />
                  Set password
                </button>
              </span>
              {server && (
                <span className="hint" data-testid="host-status">
                  {serverText(server)}
                </span>
              )}
            </form>
          )}
        </section>
        {mode === "host" && (
          <section className="card" data-section="sessions" aria-labelledby="set-sessions">
            <h3 id="set-sessions">
              <Icon name="folder" size={14} />
              Sessions
            </h3>
            <label className="field">
              <span className="hint">Save location: one folder per session (empty = Shatter\sessions in your user folder)</span>
              <span className="inrow">
                <input type="text" aria-label="Save location" value={saveLocation} placeholder={desktop ? "[your user folder]\\Shatter\\sessions" : "Shatter/sessions"} onChange={(e) => setSaveLocation(e.target.value)} />
                {desktop && onChooseFolder && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      void onChooseFolder(saveLocation).then((dir) => {
                        if (dir) setSaveLocation(dir);
                      });
                    }}
                  >
                    <Icon name="folder-open" />
                    Choose folder
                  </button>
                )}
              </span>
            </label>
            {desktop && server?.saveLocation && (
              <span className="hint">
                In use: <code>{server.saveLocation}</code>
              </span>
            )}
          </section>
        )}
        {desktop && folders && onSaveFolders && <FoldersCard folders={folders} onSave={onSaveFolders} onChooseFolder={onChooseFolder} />}
        {onSaveClipPrefs && (
          <section className="card" data-section="clipboard" aria-labelledby="set-clipboard">
            <h3 id="set-clipboard">
              <Icon name="clipboard" size={14} />
              Clipboard
            </h3>
            <label className="field">
              <span className="hint">
                Clip count: copies kept per session on this PC ({CLIP_COUNT_RANGE.min}–{CLIP_COUNT_RANGE.max}, default {DEFAULT_CLIP_PREFS.clipCount}); the oldest drops
              </span>
              <input type="number" inputMode="numeric" min={CLIP_COUNT_RANGE.min} max={CLIP_COUNT_RANGE.max} step={1} aria-label="Clip count" aria-invalid={!clipCheck.countOk} value={clipCount} onChange={(e) => setClipCount(e.target.value)} />
            </label>
            <label className="field">
              <span className="hint">Storage limit (MB): all copies on this PC together (default {DEFAULT_CLIP_PREFS.storageLimitMB}); the oldest drops</span>
              <input type="number" inputMode="numeric" min={1} step={1} aria-label="Storage limit (MB)" aria-invalid={!clipCheck.storageOk} value={storageMB} onChange={(e) => setStorageMB(e.target.value)} />
            </label>
            {!clipCheck.value && (
              <span className="hint" role="alert">
                {!clipCheck.countOk ? `The clip count must be a whole number from ${CLIP_COUNT_RANGE.min} to ${CLIP_COUNT_RANGE.max}.` : "The storage limit must be a whole number of MB, at least 1."}
              </span>
            )}
            {onSaveHandoff && (
              <>
                <h4 className="cardsub">Claude Code</h4>
                <label className="field">
                  <span className="hint">Claude Code project folders: where the session-end hook goes (docs/claude-code-hook.md). One folder per line</span>
                  <textarea aria-label="Claude Code project folders" rows={3} value={ccFolders} placeholder="[Claude Code project folders, one per line]" onChange={(e) => setCcFolders(e.target.value)} />
                </label>
                <label className="field">
                  <span className="hint">Summary request wording: what Copy request puts on the clipboard (empty = the draft wording)</span>
                  <input type="text" aria-label="Summary request wording" value={wording} placeholder="[Summary request wording]" onChange={(e) => setWording(e.target.value)} />
                </label>
              </>
            )}
          </section>
        )}
        {onSaveRemote && (
          <section className="card" data-section="remote" aria-labelledby="set-remote">
            <h3 id="set-remote">
              <Icon name="monitor" size={14} />
              Remote viewing
            </h3>
            <label className="field">
              <span className="hint">VNC ports: numbers separated by commas or spaces; the first is used for a VNC shortcut without a port (empty = {DEFAULT_VNC_PORT})</span>
              <input type="text" inputMode="numeric" aria-label="VNC ports" aria-invalid={parsedPorts === null} value={vncPorts} placeholder="[VNC ports]" onChange={(e) => setVncPorts(e.target.value)} />
            </label>
            {parsedPorts === null && (
              <span className="hint" role="alert">
                VNC ports must be whole numbers from 1 to 65535, separated by commas or spaces.
              </span>
            )}
            <label className="field">
              <span className="hint">Control rule: when Control may be used on a remote PC (shown on the Control button)</span>
              <input type="text" aria-label="Control rule" value={controlRule} placeholder="[Control rule]" onChange={(e) => setControlRule(e.target.value)} />
            </label>
            <label className="field">
              <span className="hint">UltraVNC settings file (Windows): the ultravnc.ini that sets UltraVNC's port, password and allowed hosts. Empty = Shatter does not start UltraVNC</span>
              <input type="text" aria-label="UltraVNC settings file" value={uvncFile} placeholder="[UltraVNC settings file]" onChange={(e) => setUvncFile(e.target.value)} />
            </label>
          </section>
        )}
        {onSaveSavedPorts && (
          <section className="card" data-section="ports" aria-labelledby="set-ports">
            <h3 id="set-ports">
              <Icon name="globe" size={14} />
              Open port
            </h3>
            <label className="field">
              <span className="hint">Saved ports: node:port, separated by commas or spaces (listed under their node in Open port)</span>
              <input type="text" aria-label="Saved ports" aria-invalid={parsedSaved === null} value={savedText} placeholder="[Saved ports]" onChange={(e) => setSavedText(e.target.value)} />
            </label>
            {parsedSaved === null && (
              <span className="hint" role="alert">
                Saved ports must be node:port, like pc-2:8080: a node of letters, digits, &apos;.&apos; and &apos;-&apos;, and a port from 1 to 65535.
              </span>
            )}
          </section>
        )}
        {showFrag && (
          <section className="card" data-section="frag" aria-labelledby="set-frag">
            <h3 id="set-frag">
              <Icon name="message-square" size={14} />
              Frag
            </h3>
            <label className="field">
              <span className="hint">Netting host: all of Frag&apos;s AI goes through Netting core here; host, host:port or http(s)://host:port (empty = none)</span>
              <input type="text" aria-label="Netting host" aria-invalid={!hostCheck.ok} value={nettingHost} placeholder="[netting-host]" onChange={(e) => setNettingHost(e.target.value)} />
            </label>
            {!hostCheck.ok && (
              <span className="hint" role="alert">
                {hostCheck.error}
              </span>
            )}
            <label className="field">
              <span className="hint">Claude Code path: used only when no Netting host answers and Claude Code is signed in on this PC (empty = claude on PATH)</span>
              <input type="text" aria-label="Claude Code path" aria-invalid={!pathCheck.ok} value={claudePath} placeholder="[Claude Code path]" onChange={(e) => setClaudePath(e.target.value)} />
            </label>
            {!pathCheck.ok && (
              <span className="hint" role="alert">
                {pathCheck.error}
              </span>
            )}
          </section>
        )}
        <section className="card" data-section="appearance" aria-labelledby="set-appearance">
          <h3 id="set-appearance">
            <Icon name="palette" size={14} />
            Appearance
          </h3>
          <div className="seg" role="group" aria-label="Theme">
            {THEMES.map((t) => (
              <button key={t} type="button" aria-pressed={theme === t} onClick={() => onTheme(t)}>
                {THEME_NAME[t]}
              </button>
            ))}
          </div>
          <div className="swatches" role="group" aria-label="Aura ground">
            {AURA_GROUNDS.map((g) => (
              <button
                key={g}
                type="button"
                className="sw"
                data-aura-theme={g}
                title={cap(g)}
                aria-label={cap(g)}
                aria-pressed={theme === "aura" && aura === g}
                onClick={() => {
                  onTheme("aura");
                  onAura(g);
                }}
              />
            ))}
          </div>
          <span className="hint">{theme === "aura" ? `Aura ${cap(aura)}` : THEME_NAME[theme]}</span>
        </section>
        <section className="card" data-section="about" aria-labelledby="set-about">
          <h3 id="set-about">
            <Icon name="info" size={14} />
            About
          </h3>
          <div className="about">
            <ShatterMark size={32} />
            <span className="word">Shatter</span>
            <span className="hint" data-testid="version">
              Version {__SHATTER_VERSION__}
            </span>
          </div>
          <span className="hint">Block Concepts LLC</span>
        </section>
      </div>
    </div>
  );
}

export interface Notice {
  tone: "error" | "success";
  text: string;
}

export function Toasts({ notice }: { notice: Notice | null }) {
  if (!notice) return null;
  return (
    <div className="toasts">
      <div className={`toast${notice.tone === "error" ? " error" : ""}`} role={notice.tone === "error" ? "alert" : "status"} data-testid="notice">
        {notice.text}
      </div>
    </div>
  );
}
