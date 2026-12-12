// The right panel: Frag's chat. Top to bottom: the mark and Frag with Share / Make local and Collapse, the chat history
// (newest at the bottom, next to the message box), the Subject picker and the message box fixed at the bottom. Enter sends,
// Shift+Enter starts a new line, Ctrl+Shift+F focuses the message box (T6). Answers show Seen / Assumed and the shot (T6).
import { useEffect, useId, useRef, useState } from "react";
import { FragMark, Icon } from "../ds";
import { DEFAULT_SUBJECT_ID, SUBJECTS } from "../frag/subjects";
import { AI_OFF_MESSAGE } from "../native/engine";
import { choosableId, loadCharacterId, packById, saveCharacterId } from "../frag/character";
import { CharacterPicker } from "./CharacterPicker";
import { PackIcon } from "./PackIcon";
import { addMessage, cleanQuestion, placeholderEngine, readAnswer, settle, type Attachment, type Engine, type Message } from "./chat";

export interface ChatCharacter {
  id: string;
  name: string;
}

export const DEFAULT_CHARACTER: ChatCharacter = { id: "frag", name: "Frag" };

export interface ChatPanelProps {
  engine?: Engine;
  /** Collapse the chat to the Frag circle (the shell shows ChatBubble). */
  onCollapse?: () => void;
  /** What the viewing area shows; Frag sees it with every question. */
  viewing?: Attachment | null;
  /** Hidden but kept (another session in front, or the chat collapsed): the conversation stays. */
  hidden?: boolean;
  /** T4: no engine (no Netting host reachable, this PC not connected to Claude): no Send, the message box says why. */
  aiOff?: boolean;
  /** T4: a note shown under a question about what was not sent with it (the shell: photos are not sent yet). */
  attachmentNote?: (attachment: Attachment) => string | undefined;
  /** T6: the pack that answers at mount. T10: without it, the character remembered on this PC (frag.character, else Frag);
   *  the picker in the header changes it for this chat. */
  character?: ChatCharacter;
  /** T6: the thread's messages at mount (restore); read once. */
  initialMessages?: Message[];
  /** T6: called after every change of the list (pending included). */
  onMessages?: (messages: readonly Message[]) => void;
  /** T6: the thread's scope; Share or Make local in the header. */
  scope?: "local" | "shared";
  onShare?: (options: { includeShots: boolean }) => void;
  onMakeLocal?: () => void;
  /** T6: the shell bumps it to focus the message box (Ctrl+Shift+F while the chat was collapsed). */
  focusSignal?: number;
}

/** Ctrl+Shift+F (or Cmd+Shift+F): focus the message box (T6, A). */
export const isFocusKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.code === "KeyF" || e.key === "F" || e.key === "f");

export function ChatPanel({
  engine = placeholderEngine,
  onCollapse,
  viewing = null,
  hidden = false,
  aiOff = false,
  attachmentNote,
  character: initialCharacter,
  initialMessages,
  onMessages,
  scope = "local",
  onShare,
  onMakeLocal,
  focusSignal = 0,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<Message[]>(() => initialMessages ?? []);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [subjectId, setSubjectId] = useState(DEFAULT_SUBJECT_ID);
  const [asking, setAsking] = useState(false);
  // T10: the character of this chat. Switching changes the voice of the next answers only; the thread stays.
  const [character, setCharacter] = useState<ChatCharacter>(() => {
    const p = packById(initialCharacter ? choosableId(initialCharacter.id) : loadCharacterId());
    return p ? { id: p.id, name: p.name } : DEFAULT_CHARACTER;
  });
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const textOnly = useRef<HTMLButtonElement>(null);
  const withShots = useRef<HTMLButtonElement>(null);
  // Share or Make local: focus comes back here when the question closes.
  const headButton = useRef<HTMLButtonElement>(null);
  const focusBack = useRef(false);
  const subjectLabel = useId();

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Every change of the list after mount goes to the shell (it saves settled threads).
  const report = useRef(onMessages);
  report.current = onMessages;
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    report.current?.(messages);
  }, [messages]);

  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isFocusKey(e)) return;
      e.preventDefault();
      if (!e.repeat) box.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden]);

  // Only a new signal focuses (not a tab switch); the hidden chats ignore it.
  const hiddenNow = useRef(hidden);
  hiddenNow.current = hidden;
  useEffect(() => {
    if (focusSignal && !hiddenNow.current) box.current?.focus();
  }, [focusSignal]);

  // The question "Include shots?" is modal: Text only first, Tab stays on its two buttons, Escape (anywhere) cancels; then
  // the focus goes back to the header button (Share after a cancel, Make local after an answer).
  useEffect(() => {
    if (!asking) {
      if (focusBack.current) {
        focusBack.current = false;
        headButton.current?.focus();
      }
      return;
    }
    textOnly.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      closeQuestion();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asking]);

  const closeQuestion = () => {
    focusBack.current = true;
    setAsking(false);
  };

  const send = async () => {
    const q = cleanQuestion(draft);
    if (!q || busy || aiOff) return;
    const history = messages.filter((m) => !m.pending && !m.error);
    const sent = viewing ?? undefined;
    const note = sent && attachmentNote ? attachmentNote(sent) : undefined;
    const shot: Partial<Message> = sent ? { image: sent.dataUrl, imageName: sent.name, ...(sent.path ? { imagePath: sent.path } : {}) } : {};
    const asked = { subjectId, characterId: character.id };
    let withQ = addMessage(messages, "grant", q, { ...shot, subjectId, ...(note ? { note } : {}) });
    withQ = addMessage(withQ, "frag", "", { pending: true, characterId: character.id, subjectId });
    const pendingId = withQ[withQ.length - 1].id;
    setMessages(withQ);
    setDraft("");
    setBusy(true);
    try {
      const r = readAnswer(await engine(q, history, sent, asked));
      setMessages((l) => settle(l, pendingId, { text: r.answer, pending: false, seen: r.seen, assumed: r.assumed, ...shot }));
    } catch (e) {
      setMessages((l) => settle(l, pendingId, { text: e instanceof Error ? e.message : String(e), pending: false, error: true }));
    } finally {
      setBusy(false);
    }
  };

  const answerShare = (includeShots: boolean) => {
    closeQuestion();
    onShare?.({ includeShots });
  };

  return (
    <aside className="chat" aria-label="Chat" data-testid="chat" hidden={hidden}>
      <div className="chathead">
        <FragMark size={22} />
        <CharacterPicker
          value={character.id}
          onChange={(id) => {
            const p = packById(choosableId(id));
            if (!p) return;
            setCharacter({ id: p.id, name: p.name });
            saveCharacterId(p.id);
          }}
        />
        <span className="chatactions">
          {scope === "shared" ? (
            <button ref={headButton} type="button" className="btn ghost small" title="Keep this thread on this PC only" onClick={() => onMakeLocal?.()}>
              Make local
            </button>
          ) : (
            <button ref={headButton} type="button" className="btn ghost small" title="Share this thread with the Frag host" aria-haspopup="dialog" aria-expanded={asking} onClick={() => setAsking(true)}>
              Share
            </button>
          )}
          {onCollapse && (
            <button type="button" className="paneltog chatcollapse" aria-label="Collapse chat" title="Collapse chat" onClick={onCollapse}>
              <Icon name="chevron-right" />
            </button>
          )}
        </span>
      </div>
      {asking && (
        <div
          className="sharedlg"
          role="dialog"
          aria-modal="true"
          aria-label="Include shots?"
          onKeyDown={(e) => {
            if (e.key !== "Tab") return;
            e.preventDefault();
            const next = document.activeElement === textOnly.current ? withShots.current : textOnly.current;
            next?.focus();
          }}
        >
          <b>Include shots?</b>
          <span className="hint">Text only shares the conversation without its pictures.</span>
          <div className="btnrow">
            <button ref={textOnly} type="button" className="btn primary" onClick={() => answerShare(false)}>
              Text only
            </button>
            <button ref={withShots} type="button" className="btn" onClick={() => answerShare(true)}>
              Include shots
            </button>
          </div>
        </div>
      )}
      <div className="chatlist" ref={list} role="log" aria-live="polite" data-testid="chat-list">
        {messages.length === 0 ? (
          <p className="empty">Ask Frag about the shot in the viewing area.</p>
        ) : (
          messages.map((m) => <ChatMessage key={m.id} m={m} active={character} />)
        )}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="subjectrow">
          <span id={subjectLabel} className="hint">
            Subject
          </span>
          <select aria-label="Subject" aria-describedby={subjectLabel} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            {SUBJECTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <textarea
          ref={box}
          aria-label="Message"
          placeholder="Ask Frag…"
          rows={3}
          disabled={aiOff}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {aiOff && (
          <p className="hint" data-testid="ai-off">
            {AI_OFF_MESSAGE}
          </p>
        )}
        <div className="composerbar">
          <span className="sees" data-testid={hidden ? undefined : "sees"}>{viewing ? `Frag sees: ${viewing.name}` : "Nothing in the viewing area"}</span>
          {!aiOff && (
            <button type="submit" className="btn primary" disabled={busy || !cleanQuestion(draft)}>
              Send
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}

/** T10: the name a Frag message is tagged with: the pack of its own characterId (an older message without one is Frag's). */
function tagOf(m: Message, active: ChatCharacter): { id: string; name: string } {
  const id = m.characterId ?? DEFAULT_CHARACTER.id;
  const p = packById(id);
  if (p) return { id: p.id, name: p.name };
  return { id: DEFAULT_CHARACTER.id, name: id === active.id ? active.name : id };
}

/** One message. Frag's answer: the character, the text (plain, A: no Markdown renderer yet), Seen, Assumed, the shot it saw. */
function ChatMessage({ m, active }: { m: Message; active: ChatCharacter }) {
  if (m.role === "grant") {
    return (
      <div className="msg grant" data-testid="msg-grant">
        <p>{m.text}</p>
        {m.image && <img src={m.image} alt={`Frag saw ${m.imageName ?? "the viewing area"}`} title={m.imageName} />}
        {m.note && (
          <span className="hint" data-testid="msg-note">
            {m.note}
          </span>
        )}
      </div>
    );
  }
  const answered = !m.pending && !m.error;
  const tag = tagOf(m, active);
  return (
    <div className={`msg frag${m.error ? " err" : ""}`} data-testid="msg-frag">
      <span className="who" data-testid="msg-character">
        <PackIcon id={tag.id} size={14} />
        {tag.name}
      </span>
      <p>{m.pending ? "Thinking…" : m.text}</p>
      {answered && <AnswerList testId="msg-seen" title="Seen" items={m.seen} />}
      {answered && <AnswerList testId="msg-assumed" title="Assumed" items={m.assumed} />}
      {answered && m.image && (
        <figure className="msgshot" data-testid="msg-shot">
          <img src={m.image} alt={`Frag saw ${m.imageName ?? "the viewing area"}`} />
          <figcaption>{m.imageName ?? "The viewing area"}</figcaption>
        </figure>
      )}
    </div>
  );
}

function AnswerList({ testId, title, items }: { testId: string; title: string; items?: string[] }) {
  if (!items?.length) return null;
  return (
    <section className="answerlist" data-testid={testId}>
      <h4>{title}</h4>
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </section>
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
