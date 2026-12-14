import { useId, useState, type FormEvent } from "react";
import { Icon } from "./Icon";

export type ComposerMode = "ask" | "note";

/** The light island. Until H6 the Ask/Note switch and photo are placeholders, and Send only calls `onSend` (Home
 *  opens the Frag tab; nothing is posted). */
export function MobileComposer({ context = "No session yet", onSend }: { context?: string; onSend?: (text: string, mode: ComposerMode) => void }) {
  const [mode, setMode] = useState<ComposerMode>("ask");
  const [draft, setDraft] = useState("");
  const inputId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    onSend?.(text, mode);
  };
  return (
    <div className="composer" data-testid="composer">
      <div className="composer__context">To session · {context}</div>
      <form className="composer__island" onSubmit={submit}>
        <div className="composer__modes" role="group" aria-label="Composer mode">
          {(["ask", "note"] as const).map((m) => (
            <button key={m} type="button" className="composer__mode" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === "ask" ? "Ask" : "Note"}
            </button>
          ))}
        </div>
        <label htmlFor={inputId} className="visually-hidden">
          Message
        </label>
        <input
          id={inputId}
          className="composer__input"
          data-testid="composer-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={mode === "ask" ? "Ask Frag…" : "Add a note…"}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button type="button" className="composer__icon-button" aria-label="Add photo">
          <Icon name="camera" size={22} strokeWidth={1.8} />
        </button>
        <button type="submit" className="composer__send" data-testid="composer-send" aria-label="Send" disabled={!draft.trim()}>
          <Icon name="send" size={20} strokeWidth={2} />
        </button>
      </form>
    </div>
  );
}
