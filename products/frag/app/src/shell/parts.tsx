// The pieces of the Frag shell (T1), copied and cut down from the Collide shell's parts.tsx: the tab bar, the Settings tab (card frame of design/screens/Settings; T11 cards: Engine, Shortcut, Shots, Save location, Host,
// Appearance, About) and the toasts.
import { useEffect, useRef, useState } from "react";
import { Icon, FragMark } from "../ds";
import { AURA_GROUNDS, DEFAULT_PORT, THEMES, validPort, validRetentionDays, type AuraGround, type Settings, type SettingsInput, type Theme } from "./prefs";
import type { Tab, TabKind } from "./tabs";

const TAB_ICON: Record<TabKind, string> = { session: "image", settings: "settings" };

/** Tabs in the header: × or a middle click closes. */
export function TabBar({ tabs, active, onActivate, onClose, onNew }: { tabs: readonly Tab[]; active: string | null; onActivate: (id: string) => void; onClose: (id: string) => void; onNew?: () => void }) {
  if (tabs.length === 0 && !onNew) return null;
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
          {t.badge && (
            <span className={`tbadge${t.badge.shared ? " shared" : ""}`} data-testid="tab-badge" title={t.badge.title}>
              {t.badge.label}
            </span>
          )}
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
      {onNew && (
        <button type="button" className="paneltog addtab" aria-label="New session" title="New session" onClick={onNew}>
          <Icon name="plus" size={16} />
        </button>
      )}
    </div>
  );
}

const THEME_NAME: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark", aura: "Aura" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export interface SettingsTabProps {
  saved: Settings;
  onSave: (s: SettingsInput) => void;
  theme: Theme;
  aura: AuraGround;
  onTheme: (t: Theme) => void;
  onAura: (a: AuraGround) => void;
  onClose: () => void;
  /** A section to bring into view when the tab opens ("appearance"). */
  focus?: string | null;
  /** T7, desktop only: set the access password of the saved mode (the host keeps its hash; a Connected PC keeps it encrypted
   *  by the OS). Resolves true when it was stored. Never kept in settings.json or the browser. */
  onSetPassword?: (password: string) => Promise<boolean>;
  /** T11: the Engine card's status line (the status bar's text) and its detail. */
  engineStatus?: { text: string; detail: string };
  /** T11: Check again (desktop: engine.status() once more; the browser build has nothing to check). */
  onCheckEngine?: () => void;
  /** T11: the user data folder and the captures folder from window.frag.settings.paths(); null = not known (browser build). */
  paths?: { saveLocation: string; capturesDir: string } | null;
}

/** T11: the text a folder shows where the browser build cannot know it. */
export const DESKTOP_ONLY_PATH = "Shown in the desktop app";
/** T11: the message box shortcut (ChatPanel isFocusKey), read-only in Run 1 (A). */
export const FOCUS_SHORTCUT = "Ctrl+Shift+F";

/** The fields of the Engine, Shots and Host cards (saved together), checked: the settings to save, or the reason they cannot be saved. */
// T9: `retentionDays` ("Keep shots (days)") is checked when given; a draft without it leaves it out.
export function checkDraft(d: { mode: Settings["mode"]; port: string; host: string; nettingHost: string; claudePath: string; retentionDays?: string }): { settings: SettingsInput } | { error: string } {
  const port = validPort(d.port);
  if (port === null) return { error: "The port must be a whole number from 1 to 65535." };
  const days = d.retentionDays === undefined ? undefined : validRetentionDays(d.retentionDays);
  if (days === null) return { error: "Keep shots must be a whole number of days from 1 to 365." };
  return { settings: { mode: d.mode, port, host: d.host.trim(), nettingHost: d.nettingHost.trim(), claudePath: d.claudePath.trim(), ...(days === undefined ? {} : { retentionDays: days }) } };
}

/** Settings (design/screens/Settings), T11 cards: Engine, Shortcut, Shots, Save location, Host, Appearance and About.
 *  Save (the bar's one button) saves every card's changed fields together. */
export function SettingsTab({ saved, onSave, theme, aura, onTheme, onAura, onClose, focus, onSetPassword, engineStatus, onCheckEngine, paths = null }: SettingsTabProps) {
  const [password, setPassword] = useState("");
  const [settingPassword, setSettingPassword] = useState(false);
  const [mode, setMode] = useState(saved.mode);
  const [port, setPort] = useState(String(saved.port));
  const [host, setHost] = useState(saved.host);
  const [nettingHost, setNettingHost] = useState(saved.nettingHost);
  const [claudePath, setClaudePath] = useState(saved.claudePath);
  const [retentionDays, setRetentionDays] = useState(String(saved.retentionDays));
  // What was saved can change underneath (the desktop app reads settings.json after the tab opened).
  useEffect(() => {
    setMode(saved.mode);
    setPort(String(saved.port));
    setHost(saved.host);
    setNettingHost(saved.nettingHost);
    setClaudePath(saved.claudePath);
    setRetentionDays(String(saved.retentionDays));
  }, [saved]);
  // Keep shots goes with the save only when it changed, so a save of the other fields never resets it (A).
  const checked = checkDraft({ mode, port, host, nettingHost, claudePath, ...(retentionDays !== String(saved.retentionDays) ? { retentionDays } : {}) });
  const error = "error" in checked ? checked.error : null;
  // T11: each card shows its own field's message.
  const portError = validPort(port) === null ? "The port must be a whole number from 1 to 65535." : null;
  const daysError = retentionDays !== String(saved.retentionDays) && validRetentionDays(retentionDays) === null ? "Keep shots must be a whole number of days from 1 to 365." : null;
  const dirty = mode !== saved.mode || port !== String(saved.port) || host.trim() !== saved.host || nettingHost.trim() !== saved.nettingHost || claudePath.trim() !== saved.claudePath || retentionDays !== String(saved.retentionDays);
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
        <button type="button" className="btn primary" disabled={!dirty || !!error} onClick={() => "settings" in checked && onSave(checked.settings)}>
          Save
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="settings" ref={body}>
        <section className="card" data-section="engine" aria-labelledby="set-engine">
          <h3 id="set-engine">
            <Icon name="cloud" size={14} />
            Engine
          </h3>
          <p className="setstatus" data-testid="settings-engine-status">
            {engineStatus?.text ?? "AI off"}
          </p>
          <span className="hint" data-testid="settings-engine-detail">
            {engineStatus?.detail ?? ""}
          </span>
          {/* T4: the Engine (SPEC "Engine"): Netting core first, then Claude Code on this PC. */}
          <label className="field">
            <span className="hint">Netting host</span>
            <input type="text" value={nettingHost} placeholder="[netting-host]" aria-label="Netting host" onChange={(e) => setNettingHost(e.target.value)} />
          </label>
          <label className="field">
            <span className="hint">Claude Code path (optional; empty = claude on PATH)</span>
            <input type="text" value={claudePath} aria-label="Claude Code path" onChange={(e) => setClaudePath(e.target.value)} />
          </label>
          <div className="btnrow">
            <button type="button" className="btn" onClick={() => onCheckEngine?.()}>
              Check again
            </button>
          </div>
        </section>
        <section className="card" data-section="shortcut" aria-labelledby="set-shortcut">
          <h3 id="set-shortcut">
            <Icon name="key" size={14} />
            Shortcut
          </h3>
          <p className="setrow">
            <kbd className="kbd">{FOCUS_SHORTCUT}</kbd>
            <span className="hint">focuses the message box of the chat in front (opens the chat when it is collapsed); fixed in this version</span>
          </p>
        </section>
        <section className="card" data-section="shots" aria-labelledby="set-shots">
          <h3 id="set-shots">
            <Icon name="camera" size={14} />
            Shots
          </h3>
          {/* T9 (D6): Local shots older than this are deleted on start and daily, unless pinned. */}
          <label className="field">
            <span className="hint">Keep shots (days; older Local shots are deleted unless pinned, default 7)</span>
            <input type="number" min={1} max={365} step={1} value={retentionDays} aria-invalid={validRetentionDays(retentionDays) === null} aria-label="Keep shots (days)" onChange={(e) => setRetentionDays(e.target.value.trim())} />
          </label>
          {daysError && (
            <span className="hint" role="alert">
              {daysError}
            </span>
          )}
          <div className="field">
            <span className="hint">Captures folder</span>
            <span className="setpath" data-testid="settings-captures-path">
              {paths?.capturesDir || DESKTOP_ONLY_PATH}
            </span>
          </div>
        </section>
        <section className="card" data-section="location" aria-labelledby="set-location">
          <h3 id="set-location">
            <Icon name="folder" size={14} />
            Save location
          </h3>
          <div className="field">
            <span className="hint">Frag keeps its settings, threads, shots and Shared items in this folder on this PC (fixed in this version)</span>
            <span className="setpath" data-testid="settings-save-location">
              {paths?.saveLocation || DESKTOP_ONLY_PATH}
            </span>
          </div>
        </section>
        <section className="card" data-section="host" aria-labelledby="set-host">
          <h3 id="set-host">
            <Icon name="server" size={14} />
            Host
          </h3>
          <label className="radio">
            <input type="radio" name="frag-mode" checked={mode === "host"} onChange={() => setMode("host")} /> <b>Frag host</b>
            <span className="hint">keeps the Shared threads and character packs; the other PCs connect to it</span>
          </label>
          <label className="radio">
            <input type="radio" name="frag-mode" checked={mode === "connected"} onChange={() => setMode("connected")} /> <b>Connected PC</b>
            <span className="hint">uses the Frag host's Shared items; Local items stay on this PC</span>
          </label>
          {mode === "connected" && (
            <label className="field">
              <span className="hint">Host address</span>
              <input type="text" value={host} placeholder="[host-pc]" onChange={(e) => setHost(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span className="hint">Host port (default {DEFAULT_PORT})</span>
            <input type="text" inputMode="numeric" value={port} aria-invalid={validPort(port) === null} aria-label="Host port" onChange={(e) => setPort(e.target.value.trim())} />
          </label>
          {portError && (
            <span className="hint" role="alert">
              {portError}
            </span>
          )}
          {onSetPassword && (
            <div className="field">
              <label className="field">
                <span className="hint">
                  Access password ({saved.mode === "host" ? "Connected PCs type it to reach this Frag host" : "the one set on the Frag host"}; set apart from Save)
                </span>
                <input type="password" autoComplete="new-password" aria-label="Access password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <div className="btnrow">
                <button
                  type="button"
                  className="btn"
                  disabled={!password || settingPassword}
                  onClick={() => {
                    setSettingPassword(true);
                    void onSetPassword(password)
                      .then((ok) => {
                        if (ok) setPassword("");
                      })
                      .finally(() => setSettingPassword(false));
                  }}
                >
                  Set password
                </button>
              </div>
            </div>
          )}
        </section>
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
            <FragMark size={32} />
            <span className="word">Frag</span>
            <span className="hint" data-testid="version">
              Version {__FRAG_VERSION__}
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
