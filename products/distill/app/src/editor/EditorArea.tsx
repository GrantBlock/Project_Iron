// SPDX-License-Identifier: AGPL-3.0-only
// The viewing area with a note open (T5, Main.dc.html): the toolbar row, the "Changed on disk" banner, the rename
// question and the 680 px page column that holds the one editor view.
import { useEffect, useRef, type ReactNode } from "react";
import { insertLink, linePrefix, wrap } from "./commands";
import type { Tab, Workspace } from "./workspace";

interface Props {
  ws: Workspace;
  tab: Tab;
}

/** A toolbar button: a mousedown never takes the focus or the selection out of the editor. */
function Btn({ label, children, onClick, disabled, pressed }: { label: string; children: ReactNode; onClick?: () => void; disabled?: boolean; pressed?: boolean }) {
  return (
    <button
      type="button"
      className="tool"
      aria-label={label}
      title={disabled ? `${label} (not available yet)` : label}
      disabled={disabled}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function EditorArea({ ws, tab }: Props) {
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
        <span className="tool-sep" aria-hidden="true" />
        <Btn label="Insert clip" disabled>
          Clip
        </Btn>
        <Btn label="Insert from Frag" disabled>
          Frag
        </Btn>
        <Btn label="Draw with pen" disabled>
          ✎
        </Btn>
        <Btn label="Record audio" disabled>
          Mic
        </Btn>
        <span className="grow" />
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
        <div className="banner notice" data-testid="jolt-warning" role="alert">
          <span>This links a Jolt file that is only on this PC: it will not open on other PCs, for anyone who opens this Shared note.</span>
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
