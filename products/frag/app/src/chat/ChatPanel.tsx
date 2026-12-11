// The right panel: Frag's chat (Run 1 start). Top to bottom: the mark and Frag, the chat history (newest at the bottom,
// next to the message box), the message box fixed at the bottom. Enter sends, Shift+Enter starts a new line.
import { useEffect, useRef, useState } from "react";
import { FragMark, Icon } from "../ds";
import { addMessage, cleanQuestion, placeholderEngine, settle, type Attachment, type Engine, type Message } from "./chat";

export interface ChatPanelProps {
  engine?: Engine;
  /** Collapse the chat to the Frag circle (the shell shows ChatBubble). */
  onCollapse?: () => void;
  /** A snapshot from the Frag circle, sent with the next question. */
  attachment?: Attachment | null;
  onClearAttachment?: () => void;
}

export function ChatPanel({ engine = placeholderEngine, onCollapse, attachment = null, onClearAttachment }: ChatPanelProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async () => {
    const q = cleanQuestion(draft);
    if (!q || busy) return;
    const history = messages.filter((m) => !m.pending && !m.error);
    const sent = attachment ?? undefined;
    let withQ = addMessage(messages, "grant", q, sent ? { image: sent.dataUrl } : {});
    withQ = addMessage(withQ, "frag", "", { pending: true });
    const pendingId = withQ[withQ.length - 1].id;
    setMessages(withQ);
    setDraft("");
    onClearAttachment?.();
    setBusy(true);
    try {
      const answer = await engine(q, history, sent);
      setMessages((l) => settle(l, pendingId, { text: answer, pending: false }));
    } catch (e) {
      setMessages((l) => settle(l, pendingId, { text: e instanceof Error ? e.message : String(e), pending: false, error: true }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="chat" aria-label="Chat" data-testid="chat">
      <div className="chathead">
        <FragMark size={22} />
        <span className="word">Frag</span>
        {onCollapse && (
          <button type="button" className="paneltog chatcollapse" aria-label="Collapse chat" title="Collapse chat" onClick={onCollapse}>
            <Icon name="chevron-right" />
          </button>
        )}
      </div>
      <div className="chatlist" ref={list} role="log" aria-live="polite" data-testid="chat-list">
        {messages.length === 0 ? (
          <p className="empty">Ask Frag about what's open in the viewing area.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}${m.error ? " err" : ""}`} data-testid={`msg-${m.role}`}>
              {m.role === "frag" && (
                <span className="who">
                  <FragMark size={14} />
                  Frag
                </span>
              )}
              <p>{m.pending ? "Thinking…" : m.text}</p>
              {m.image && <img src={m.image} alt="Snapshot sent with this question" />}
            </div>
          ))
        )}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {attachment && (
          <div className="attach" data-testid="attachment">
            <img src={attachment.dataUrl} alt="Snapshot" />
            <span>Snapshot {new Date(attachment.takenAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
            <button type="button" className="paneltog" aria-label="Remove snapshot" title="Remove snapshot" onClick={onClearAttachment}>
              <Icon name="x" size={14} />
            </button>
          </div>
        )}
        <textarea
          aria-label="Message"
          placeholder="Ask Frag…"
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button type="submit" className="btn primary" disabled={busy || !cleanQuestion(draft)}>
          Send
        </button>
      </form>
    </aside>
  );
}

/** The collapsed chat: the Frag mark in a circle at the bottom right of the viewing area. Click to open the chat. */
export function ChatBubble({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="chatbubble" aria-label="Open Frag chat" title="Open Frag chat" data-testid="chat-bubble" onClick={onOpen}>
      <FragMark size={36} />
    </button>
  );
}
