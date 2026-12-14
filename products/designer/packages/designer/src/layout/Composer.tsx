/**
 * The two composers: the desktop one at the bottom of the Chat tab (a textarea: Enter sends,
 * Shift+Enter is a new line) and the phone dock's one-line field. Each keeps its own draft and
 * clears it only when the Designer accepts the message (not while a reply is pending).
 */
import { useState, type KeyboardEvent } from "react";
import { Icon } from "./Icon";

export interface ComposerProps {
  /** Lower-case name of the selected part, or null. */
  partName: string | null;
  /** Tries to send `text`; true when it was accepted. */
  onSend(text: string): boolean;
}

function useDraft(onSend: (text: string) => boolean) {
  const [draft, setDraft] = useState("");
  const armed = draft.trim().length > 0;
  const send = () => {
    if (armed && onSend(draft)) setDraft("");
  };
  return { draft, setDraft, armed, send };
}

export function Composer({ partName, context, hidden, onSend }: ComposerProps & { context: string; hidden: boolean }) {
  const { draft, setDraft, armed, send } = useDraft(onSend);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  return (
    <div className="p8-compose" hidden={hidden}>
      <div className="de-composer">
        <textarea
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={partName ? `Describe a change to the ${partName}` : "Describe a change or an alternative"}
          aria-label="Describe a change"
        />
        <div className="de-composer-bar">
          {/* D07/D08: pick a model from the host's Vault. */}
          <button
            className="de-iconbtn de-iconbtn-sm de-iconbtn-outline"
            type="button"
            aria-label="Reference a model from Vault"
            title="Reference a model from Vault"
          >
            <Icon name="vault" />
          </button>
          {/* The chat's context (D07): the selected part the message is about, as the prototype shows it. */}
          <span className="de-composer-meta" data-designer="chat-context" title={context ? `About: ${context}` : undefined}>
            {context}
          </span>
          <span className="de-spacer" />
          <button className={`de-iconbtn de-iconbtn-send${armed ? " is-armed" : ""}`} type="button" disabled={!armed} aria-label="Send" onClick={send}>
            <Icon name="send" size={18} stroke={1.8} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Phone only: the composer in the bottom dock. */
export function DockComposer({ partName, onSend }: ComposerProps) {
  const { draft, setDraft, armed, send } = useDraft(onSend);
  return (
    <div className="p8-ask">
      <span className="p8-ctx" />
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        placeholder={partName ? `Change the ${partName}` : "Describe a change"}
        aria-label="Ask about this model"
        enterKeyHint="send"
      />
      <button className={`de-iconbtn de-iconbtn-send${armed ? " is-armed" : ""}`} type="button" disabled={!armed} aria-label="Send" onClick={send}>
        <Icon name="send" size={18} stroke={1.8} />
      </button>
    </div>
  );
}
