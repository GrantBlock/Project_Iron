// SPDX-License-Identifier: AGPL-3.0-only
// The viewing area with a note open (T5, Main.dc.html): the toolbar row, the "Changed on disk" banner, the rename
// question and the 680 px page column that holds the one editor view.
import { useEffect, useRef, type ReactNode } from "react";
import { insertLink, linePrefix, wrap } from "./commands";
import type { Tab, Workspace } from "./workspace";
import { NEEDS_AGENT_TEXT, NEEDS_HOST_TEXT, type Integrations } from "../integrations/controller";
import type { AiController } from "../ai/controller";
import { DistillMenu } from "../ai/DistillMenu";
import type { InkController } from "../ink/controller";
import type { AudioController } from "../audio/controller";
import { chipText } from "../audio/model";

interface Props {
  ws: Workspace;
  tab: Tab;
  /** T9: Insert file, Insert clip, Insert from Frag and Send to Collide (absent: the four stay disabled). */
  ig?: Integrations;
  /** T10: the Distill menu and the AI toggle. */
  ai?: AiController;
  /** T12: the pen (absent: disabled). */
  ink?: InkController;
  /** T16: the recorder (absent: disabled). */
  audio?: AudioController;
}

/** A toolbar button: a mousedown never takes the focus or the selection out of the editor. */
function Btn({ label, children, onClick, disabled, pressed, reason, onHover }: { label: string; children: ReactNode; onClick?: () => void; disabled?: boolean; pressed?: boolean; reason?: string; onHover?: () => void }) {
  return (
    <button
      type="button"
      className="tool"
      aria-label={label}
      title={disabled ? (reason ?? `${label} (not available yet)`) : label}
      disabled={disabled}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()}
      onPointerEnter={onHover}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function EditorArea({ ws, tab, ig, ai, ink, audio }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const distillBtn = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => ws.mount(host.current!), [ws]);

  const run = (fn: () => void) => () => {
    fn();
    ws.editorView?.focus();
  };
  const view = () => ws.editorView;
  const v = (fn: (ev: NonNullable<ReturnType<typeof view>>) => void) => run(() => {
    const ev = view();
    if (ev) fn(ev);
  });

  // T9 (A): a button whose backend is missing is disabled, not hidden, and its title says why.
  const agent = !!ig?.status.agent;
  const hostOn = !!ig?.status.host;
  const noFile = !tab.path;
  const sendReason = !agent ? `Send to Collide ${NEEDS_AGENT_TEXT}` : noFile ? "Send to Collide: save the note first, it has no file yet" : undefined;

  return (
    <div className="editor-area">
      <div className="editor-toolbar" role="toolbar" aria-label="Formatting" data-testid="editor-toolbar">
        <Btn label="Bold" onClick={v((x) => wrap(x, "**"))}>
          <b>B</b>
        </Btn>
        <Btn label="Italic" onClick={v((x) => wrap(x, "_"))}>
          <i>I</i>
        </Btn>
        <Btn label="Heading" onClick={v((x) => linePrefix(x, "# "))}>
          H
        </Btn>
        <Btn label="Bulleted list" onClick={v((x) => linePrefix(x, "- "))}>
          •
        </Btn>
        <Btn label="Task" onClick={v((x) => linePrefix(x, "- [ ] "))}>
          ☐
        </Btn>
        <Btn label="Link to note" onClick={v(insertLink)}>
          [[ ]]
        </Btn>
        <Btn label="Insert image" onClick={() => file.current?.click()}>
          Img
        </Btn>
        <Btn label="Insert file" disabled={!agent} reason={`Insert file ${NEEDS_AGENT_TEXT}`} onClick={() => ig && void ig.insertFile(tab)}>
          File
        </Btn>
        <span className="tool-sep" aria-hidden="true" />
        <Btn label="Insert clip" disabled={!hostOn} reason={`Insert clip ${NEEDS_HOST_TEXT}`} onClick={() => ig?.showClips()}>
          Clip
        </Btn>
        <Btn label="Insert from Frag" disabled={!hostOn} reason={`Insert from Frag ${NEEDS_HOST_TEXT}`} onClick={() => ig?.openFrag(tab)}>
          Frag
        </Btn>
        <Btn label="Draw with pen" onHover={() => ink?.preload()} disabled={!ink || !!ink.reason(tab)} reason={ink?.reason(tab) ?? "Draw with pen: the pen is not available in this window"} onClick={() => ink && void ink.drawNew(tab)}>
          ✎
        </Btn>
        <Btn label="Record audio" disabled={!audio || !!audio.reason(tab) || audio.recording} reason={audio?.reason(tab) ?? (audio?.recording ? "Record audio: a recording is running" : "Record audio: recording is not available in this window")} onClick={() => audio && void audio.record(tab)}>
          Mic
        </Btn>
        <span className="grow" />
        <Btn label="Send to Collide" disabled={!!sendReason} reason={sendReason} onClick={() => ig && void ig.sendNote(tab)}>
          Send ↗
        </Btn>
        <Btn label="Source view" pressed={tab.view === "source"} onClick={run(() => ws.toggleView(tab.id))}>
          Source
        </Btn>
        <button
          ref={distillBtn}
          type="button"
          className="tool"
          aria-label="Distill"
          title="Distill actions"
          aria-haspopup="menu"
          aria-expanded={!!ai?.menuOpen}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => ai?.toggleMenu()}
        >
          Distill ▾
        </button>
        {/* T10: the note's own `ai:` flag (manual / enabled), never hidden, works with no AI service (A). */}
        <Btn label="AI" pressed={tab.note?.ai === "enabled"} onClick={() => void ai?.toggleAi()}>
          {tab.note?.ai === "enabled" ? "AI ●" : "AI ○"}
        </Btn>
        <input
          ref={file}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            ws.insertFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>
      {audio?.recording && (
        <div className="banner rec-bar" data-testid="rec-bar" role="status">
          <span className="rec-dot" aria-hidden="true" />
          <span>Recording</span>
          <span data-testid="rec-time">{`${Math.floor(audio.seconds / 60)}:${String(audio.seconds % 60).padStart(2, "0")}`}</span>
          <span className="grow" />
          <button type="button" className="ctl tap" data-testid="rec-cancel" onMouseDown={(e) => e.preventDefault()} onClick={() => audio.cancel()}>
            Cancel
          </button>
          <button type="button" className="ctl primary tap" data-testid="rec-stop" onMouseDown={(e) => e.preventDefault()} onClick={() => void audio.stopAndSave()}>
            Stop
          </button>
        </div>
      )}
      {audio?.error && !audio.recording && (
        <div className="banner rec-error" data-testid="rec-error" role="alert">
          <span>{audio.error}</span>
        </div>
      )}
      {audio?.kept.map((p, i) =>
        p.message ? (
          <div key={i} className="banner rec-error" data-testid="rec-error" role="alert">
            <span>{p.message}</span>
            <span className="grow" />
            {p.url && p.name && (
              <a className="ctl tap" data-testid="rec-download" href={p.url} download={p.name}>
                Download
              </a>
            )}
            <button type="button" className="ctl tap" data-testid="rec-discard" onMouseDown={(e) => e.preventDefault()} onClick={() => audio.discard(p)}>
              Discard
            </button>
            <button type="button" className="ctl primary tap" data-testid="rec-retry" onMouseDown={(e) => e.preventDefault()} onClick={() => void audio.retry(p)}>
              Retry
            </button>
          </div>
        ) : null,
      )}
      {audio?.job(tab) && (
        <div className="transcribe-chip" data-testid="transcribe-chip" role="status" data-state={audio.job(tab)!.state}>
          {chipText(audio.job(tab)!.state)}
        </div>
      )}
      {ai?.menuOpen && <DistillMenu ai={ai} ws={ws} anchor={() => distillBtn.current} />}
      {tab.conflict && (
        <div className="banner" data-testid="changed-on-disk" role="alert">
          <span>Changed on disk</span>
          <span className="hint">Another program changed this note while it had unsaved text here.</span>
          <span className="grow" />
          <button type="button" className="ctl" onMouseDown={(e) => e.preventDefault()} onClick={() => void ws.keepMine(tab.id)}>
            Keep mine
          </button>
          <button type="button" className="ctl" onMouseDown={(e) => e.preventDefault()} onClick={() => void ws.loadTheirs(tab.id)}>
            Load theirs
          </button>
        </div>
      )}
      {ws.joltWarning?.tabId === tab.id && (
        <div className="banner jolt-warning" data-testid="jolt-warning" role="alert">
          <span>This links a Local Jolt file, only on this PC: other PCs will not be able to open it from this Shared note.</span>
          <span className="grow" />
          <button type="button" className="ctl" onMouseDown={(e) => e.preventDefault()} onClick={() => ws.dismissJoltWarning()}>
            Got it
          </button>
        </div>
      )}
      {ws.notice && (
        <div className="banner notice" data-testid={ws.notice.kind === "split" ? "split-notice" : "editor-notice"} role="status">
          {ws.notice.text}
        </div>
      )}
      <div className="editor-scroll">
        <div className="editor-page" data-testid="editor-page" ref={host} />
      </div>
      {tab.renameAsk !== null && (
        <div className="dialog rename" role="dialog" aria-label="Rename file?">
          <strong>Rename file?</strong>
          <p className="hint">
            The title is now “{tab.renameAsk}”. Rename the file to match?
          </p>
          <div className="row">
            <button type="button" className="ctl primary" onMouseDown={(e) => e.preventDefault()} onClick={() => void ws.answerRename(tab.id, true)}>
              Rename file
            </button>
            <button type="button" className="ctl" onMouseDown={(e) => e.preventDefault()} onClick={() => void ws.answerRename(tab.id, false)}>
              Keep file name
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
