// SPDX-License-Identifier: AGPL-3.0-only
// The viewing area with a note open (T5, Main.dc.html): the toolbar row, the "Changed on disk" banner, the rename
// question and the 680 px page column that holds the one editor view.
import { useEffect, useRef, type ReactNode } from "react";
import { insertLink, linePrefix, wrap } from "./commands";
import type { Tab, Workspace } from "./workspace";
import { NEEDS_AGENT_TEXT, NEEDS_HOST_TEXT, type Integrations } from "../integrations/controller";

interface Props {
  ws: Workspace;
  tab: Tab;
  /** T9: Insert file, Insert clip, Insert from Frag and Send to Collide (absent: the four stay disabled). */
  ig?: Integrations;
}

/** A toolbar button: a mousedown never takes the focus or the selection out of the editor. */
function Btn({ label, children, onClick, disabled, pressed, reason }: { label: string; children: ReactNode; onClick?: () => void; disabled?: boolean; pressed?: boolean; reason?: string }) {
  return (
    <button
      type="button"
      className="tool"
      aria-label={label}
      title={disabled ? (reason ?? `${label} (not available yet)`) : label}
      disabled={disabled}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function EditorArea({ ws, tab, ig }: Props) {
  const host = useRef<HTMLDivElement>(null);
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
  const collideReason = !agent ? `Send to Collide ${NEEDS_AGENT_TEXT}` : noFile ? "Send to Collide: save the note first, it has no file yet" : undefined;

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
        <Btn label="Draw with pen" disabled>
          ✎
        </Btn>
        <Btn label="Record audio" disabled>
          Mic
        </Btn>
        <span className="grow" />
        <Btn label="Send to Collide" disabled={!!collideReason} reason={collideReason} onClick={() => ig && void ig.sendToCollide(tab)}>
          Collide ↗
        </Btn>
        <Btn label="Source view" pressed={tab.view === "source"} onClick={run(() => ws.toggleView(tab.id))}>
          Source
        </Btn>
        <Btn label="Distill" onClick={run(() => ws.showNotice("info", "Distill actions arrive with T10."))}>
          Distill ▾
        </Btn>
        <Btn label="AI" pressed={false} onClick={run(() => ws.showNotice("info", "AI on/off arrives with T10."))}>
          AI ○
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
