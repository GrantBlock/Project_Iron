// SPDX-License-Identifier: AGPL-3.0-only
// T9: the Settings view (test/T9-CONTRACT.md sections 1 to 5), in Collide's Settings card frame: Netting, Device,
// Clipboard, Appearance, About, with one Save for the view. Edits are a draft until Save; Save checks every field and saves
// nothing when one is refused. The enrolment code lives in this component's state only (never stored, logged or hooked).
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon, JoltMark } from "../ds";
import { AURA_GROUNDS, THEME_BUTTONS, groundName, type AuraGround, type Prefs, type Theme } from "../shell/prefs";
import type { NettingStatus } from "../contract";
import { DEFAULT_SETTINGS, type JoltSettings } from "../native/settings";
import { HISTORY, SIZE_MB, parseAgentAddress, parseHistory, parseProcessName, parseSizeMb } from "./clamp";
import { isDefaultApp } from "./denylist";
import type { AgentInfo } from "./agentApi";
import type { SettingsSource } from "./source";
import "./settings.css";

/** How often the Netting and Device cards ask the Agent (the 5 s promise of section 3). */
export const INFO_POLL_MS = 2000;

export interface SettingsViewProps {
  source?: SettingsSource;
  netting: NettingStatus;
  prefs: Prefs;
  onTheme: (t: Theme) => void;
  onAura: (g: AuraGround) => void;
  onClose: () => void;
}

type Errors = Partial<Record<"agent" | "history" | "size" | "denylist" | "save", string>>;

const NO_INFO: AgentInfo = { coreAddress: null, enrolled: null };
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** The address as shown in the field, compared after parsing (spaces, case). */
const norm = (text: string) => {
  const r = parseAgentAddress(text);
  return r.ok ? r.address : text.trim();
};

export function SettingsView({ source, netting, prefs, onTheme, onAura, onClose }: SettingsViewProps) {
  const [base, setBase] = useState<{ saved: JoltSettings; inUse: string }>({ saved: { ...DEFAULT_SETTINGS }, inUse: DEFAULT_SETTINGS.agentAddress });
  const [address, setAddress] = useState(DEFAULT_SETTINGS.agentAddress);
  const [history, setHistory] = useState(String(DEFAULT_SETTINGS.historyMax));
  const [size, setSize] = useState(String(DEFAULT_SETTINGS.maxMb));
  const [list, setList] = useState<string[] | null>(null);
  const [listBase, setListBase] = useState<string[] | null>(null);
  const [newName, setNewName] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<AgentInfo>(NO_INFO);
  const [code, setCode] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // Escape closes the view (as the button).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The saved values and the address in use, once.
  useEffect(() => {
    if (!source) return;
    source.load().then(
      (b) => {
        if (!live.current) return;
        setBase(b);
        setAddress(b.inUse);
        setHistory(String(b.saved.historyMax));
        setSize(String(b.saved.maxMb));
      },
      () => undefined,
    );
  }, [source]);

  // The Agent's denylist (read when Settings opens; again when Netting comes back and it was not read yet).
  const loadList = useCallback(() => {
    if (!source) return;
    source.denylist().then(
      (l) => {
        if (!live.current) return;
        setList(l);
        setListBase(l);
      },
      () => undefined,
    );
  }, [source]);
  useEffect(() => loadList(), [loadList]);
  useEffect(() => {
    if (netting === "connected" && list === null) loadList();
  }, [netting, list, loadList]);

  // Core address and enrolled, every 2 s (only the newest answer counts).
  useEffect(() => {
    if (!source) return;
    let n = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const mine = ++n;
      source.info().then(
        (i) => live.current && mine === n && setInfo(i),
        () => live.current && mine === n && setInfo(NO_INFO),
      ).finally(() => {
        if (live.current) timer = setTimeout(tick, INFO_POLL_MS);
      });
    };
    tick();
    return () => {
      n++;
      if (timer) clearTimeout(timer);
    };
  }, [source]);

  // The one-time code while not enrolled; gone once enrolled or while the Agent does not answer.
  useEffect(() => {
    if (!source) return;
    if (info.enrolled !== false) {
      setCode(null);
      return;
    }
    if (code !== null) return;
    let ok = true;
    source.enrolCode().then(
      (c) => ok && live.current && setCode(c),
      () => undefined,
    );
    return () => {
      ok = false;
    };
  }, [source, info.enrolled, code]);

  const newCode = async () => {
    if (!source) return;
    const c = await source.newEnrolCode().catch(() => null);
    if (live.current && c) setCode(c);
  };

  const add = () => {
    const r = parseProcessName(newName, list ?? []);
    if (!r.ok) {
      setErrors((e) => ({ ...e, denylist: r.message }));
      return;
    }
    setList((l) => [...(l ?? []), r.name]);
    setNewName("");
    setErrors((e) => ({ ...e, denylist: undefined }));
  };
  const onNameKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };

  const save = async () => {
    setStatus("");
    setNote("");
    const a = parseAgentAddress(address);
    const h = parseHistory(history);
    const m = parseSizeMb(size);
    const errs: Errors = {};
    if (!a.ok) errs.agent = a.message;
    if (h === null) errs.history = `History size is a whole number of clips, ${HISTORY.min} to ${HISTORY.max}.`;
    if (m === null) errs.size = `Size limit is a number of MB, ${SIZE_MB.min} to ${SIZE_MB.max}.`;
    if (!a.ok || h === null || m === null) {
      setErrors(errs);
      return;
    }
    setErrors({});
    if (!source) return;
    const edited = a.address !== norm(base.inUse);
    const next: JoltSettings = { agentAddress: edited ? a.address : base.saved.agentAddress, historyMax: h, maxMb: m };
    setBusy(true);
    try {
      const saved = await source.save(next);
      const inUse = edited ? saved.agentAddress : base.inUse;
      if (!live.current) return;
      setBase({ saved, inUse });
      setAddress(inUse);
      setHistory(String(saved.historyMax));
      setSize(String(saved.maxMb));
      const listEdited = !!list && !!listBase && !sameList(list, listBase);
      if (edited) {
        // The draft list was read from the Agent in use before this Save: it is not sent to either Agent; the list is read
        // again from the Agent now in use (test/T9-CONTRACT.md section 3, review r1).
        setList(null);
        setListBase(null);
        loadList();
        setNote(listEdited ? "The app list was not sent: it came from the previous Agent. It now shows this Agent's list; add the apps again and Save." : "");
      } else if (listEdited) {
        const out = await source.saveDenylist(list);
        if (!live.current) return;
        setList(out);
        setListBase(out);
      }
      setStatus("Saved");
    } catch (e) {
      if (live.current) setErrors({ save: message(e) });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const invalid = (k: keyof Errors) => (errors[k] ? true : undefined);
  const enrolled = info.enrolled === true;

  return (
    <section className="settings" data-testid="settings" role="region" aria-label="Settings">
      <div className="sethead">
        <h2>Settings</h2>
        <span className="grow" />
        <button type="button" className="round ghost" data-testid="settings-close" aria-label="Close settings" title="Close settings" onClick={onClose}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="setcards">
        <section className="setcard" data-testid="settings-card" data-section="netting" aria-labelledby="set-netting">
          <h3 id="set-netting">
            <Icon name="server" size={14} />
            Netting
          </h3>
          <label className="setfield">
            <span className="hint">Agent address</span>
            <input
              type="text"
              inputMode="url"
              spellCheck={false}
              autoComplete="off"
              data-testid="settings-agent-address"
              aria-invalid={invalid("agent")}
              aria-describedby={errors.agent ? "settings-error-agent" : undefined}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setErrors((x) => ({ ...x, agent: undefined }));
              }}
            />
          </label>
          {errors.agent && (
            <span className="err" id="settings-error-agent" data-testid="settings-error-agent" role="alert">
              {errors.agent}
            </span>
          )}
          <span className="hint">The Netting Agent on this PC: 127.0.0.1 or localhost and a port. A new address is used after Save.</span>
          <div className="row">
            <span className="hint">Core address</span>
            <span className="mono" data-testid="settings-core-address" role="textbox" aria-readonly="true" aria-label="Core address">
              {info.coreAddress ?? "—"}
            </span>
          </div>
          <div className="row">
            <span className="hint">Status</span>
            <span className="pill" data-testid="settings-netting-status" data-state={netting}>
              {netting}
            </span>
          </div>
        </section>

        <section className="setcard" data-testid="settings-card" data-section="device" aria-labelledby="set-device">
          <h3 id="set-device">
            <Icon name="key" size={14} />
            Device
          </h3>
          <div className="row">
            <span className="hint">This PC</span>
            <b data-testid="settings-enrolled" data-enrolled={enrolled ? "true" : "false"}>
              {enrolled ? "Enrolled" : "Not enrolled"}
            </b>
          </div>
          {info.enrolled === null && <span className="hint">The Agent did not answer, so no enrolment code is shown.</span>}
          {info.enrolled === false && (
            <>
              <span className="hint">Type this one-time code on the Netting server to enrol this PC. It is never saved.</span>
              <div className="row">
                {code ? (
                  <code className="code" data-testid="settings-enrol-code">
                    {code}
                  </code>
                ) : (
                  <span className="hint">Asking the Agent for a code…</span>
                )}
                <button type="button" className="btn" data-testid="enrol-new-code" onClick={() => void newCode()}>
                  New code
                </button>
              </div>
            </>
          )}
        </section>

        <section className="setcard" data-testid="settings-card" data-section="clipboard" aria-labelledby="set-clipboard">
          <h3 id="set-clipboard">
            <Icon name="clipboard" size={14} />
            Clipboard
          </h3>
          <label className="setfield">
            <span className="hint">History size</span>
            <input
              type="text"
              inputMode="numeric"
              data-testid="settings-history-size"
              aria-invalid={invalid("history")}
              aria-describedby={errors.history ? "settings-error-history" : undefined}
              value={history}
              onChange={(e) => {
                setHistory(e.target.value);
                setErrors((x) => ({ ...x, history: undefined }));
              }}
            />
          </label>
          {errors.history && (
            <span className="err" id="settings-error-history" data-testid="settings-error-history" role="alert">
              {errors.history}
            </span>
          )}
          <span className="hint">
            Clips kept on each PC, {HISTORY.min} to {HISTORY.max}. The Agent removes the oldest.
          </span>
          <label className="setfield">
            <span className="hint">Size limit (MB)</span>
            <input
              type="text"
              inputMode="decimal"
              data-testid="settings-size-limit"
              aria-invalid={invalid("size")}
              aria-describedby={errors.size ? "settings-error-size" : undefined}
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                setErrors((x) => ({ ...x, size: undefined }));
              }}
            />
          </label>
          {errors.size && (
            <span className="err" id="settings-error-size" data-testid="settings-error-size" role="alert">
              {errors.size}
            </span>
          )}
          <span className="hint">
            All clips on each PC together, {SIZE_MB.min} to {SIZE_MB.max} MB, in whole MB.
          </span>
          <span className="hint">Apps whose clips are never captured</span>
          {list === null ? (
            <span className="hint">The Agent did not answer; the list shows when it does.</span>
          ) : (
            <ul className="denylist" data-testid="denylist-list">
              {list.map((name) => {
                const locked = isDefaultApp(name);
                return (
                  <li key={name} data-testid="denylist-item" data-name={name} data-default={locked ? "true" : "false"}>
                    <span className="mono">{name}</span>
                    {locked ? (
                      <span className="hint">default</span>
                    ) : (
                      <button type="button" className="round ghost sm" data-testid="denylist-remove" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={() => setList((l) => (l ?? []).filter((n) => n !== name))}>
                        <Icon name="x" size={14} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="row">
            <label className="setfield grow">
              <span className="hint">App to ignore</span>
              <input
                type="text"
                inputMode="text"
                spellCheck={false}
                autoComplete="off"
                placeholder="tool.exe"
                data-testid="denylist-input"
                aria-invalid={invalid("denylist")}
                aria-describedby={errors.denylist ? "settings-error-denylist" : undefined}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={onNameKey}
              />
            </label>
            <button type="button" className="btn addbtn" data-testid="denylist-add" onClick={add} disabled={list === null}>
              Add
            </button>
          </div>
          {errors.denylist && (
            <span className="err" id="settings-error-denylist" data-testid="settings-error-denylist" role="alert">
              {errors.denylist}
            </span>
          )}
        </section>

        <section className="setcard" data-testid="settings-card" data-section="appearance" aria-labelledby="set-appearance">
          <h3 id="set-appearance">
            <Icon name="palette" size={14} />
            Appearance
          </h3>
          <div className="seg" role="group" aria-label="Theme">
            {THEME_BUTTONS.map((b) => (
              <button key={b.theme} type="button" aria-pressed={prefs.theme === b.theme} onClick={() => onTheme(b.theme)}>
                {b.name}
              </button>
            ))}
          </div>
          <span className="hint">Aura ground</span>
          <div className="swatches">
            {AURA_GROUNDS.map((g) => (
              <button key={g} type="button" className="sw" data-aura-theme={g} title={groundName(g)} aria-label={groundName(g)} aria-pressed={prefs.theme === "aura" && prefs.aura === g} onClick={() => onAura(g)} />
            ))}
          </div>
          <span className="hint">Applies at once, on this computer.</span>
        </section>

        <section className="setcard" data-testid="settings-card" data-section="about" aria-labelledby="set-about">
          <h3 id="set-about">About
          </h3>
          <div className="row">
            <span className="markwrap">
              <JoltMark size={28} />
            </span>
            <b>Jolt</b>
            <span data-testid="settings-version">{__JOLT_VERSION__}</span>
          </div>
          <span data-testid="settings-licence-app">Jolt is free software under AGPL-3.0-only.</span>
          <span data-testid="settings-licence-kit">The client kit @netting/jolt-client is under Apache-2.0.</span>
        </section>
      </div>
      <div className="setfoot">
        {errors.save && (
          <span className="err" data-testid="settings-error-save" role="alert">
            {errors.save}
          </span>
        )}
        <span className="setstatus" data-testid="settings-status" role="status">
          {status}
        </span>
        {note && (
          <span className="hint" data-testid="settings-note">
            {note}
          </span>
        )}
        <span className="grow" />
        <button type="button" className="btn primary" data-testid="settings-save" disabled={busy} onClick={() => void save()}>
          Save
        </button>
      </div>
    </section>
  );
}
