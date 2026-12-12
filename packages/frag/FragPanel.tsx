// T8a: the host-mounted Frag panel (SPEC.md "Hosts"): the Frag mark and name with Collapse, the thread (newest at the bottom),
// the Subject picker and the message box fixed at the bottom. Each question captures the host's active viewing area through
// the Host API (the host decides what that area is), builds the prompt with the Frag pack and the chosen subject, and asks
// through the host's AskFn; answers show Seen / Assumed and the shot's thumbnail with the host's label (D14).
// The thread lives in memory (A: keeping it is the host's job, later through scope()). Styles: FragPanel.css, design tokens only.
// T8b: parts mode (Shatter's right sidebar, D-A12): the same three pieces rendered with createPortal into the host's three
// elements, one panel and one state; plus headerExtra, answerActions and noPicture (a question that goes without a picture).
import { useEffect, useId, useRef, useState, type ReactNode, type ReactPortal } from "react";
// packages/frag has no node_modules of its own: react-dom comes from the host app (Vite resolve.dedupe). A host whose tsconfig
// maps only "react" to its types (Collide's) cannot see react-dom's types from here, so the import is not type-checked and the
// one function used is typed below. (A @ts-ignore, not @ts-expect-error: Shatter's tsconfig does resolve it.)
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- see above
import { createPortal as reactCreatePortal } from "react-dom";
import type { AskFn, HostCapture, HostContext, PanelHost, PanelParts } from "./hostApi";
import { bundledPacks } from "./bundledPacks";
import { AI_OFF_MESSAGE } from "./engine";
import { FragMark } from "./FragMark";
import { buildPrompt, type HistoryLine } from "./prompt";
import { DEFAULT_SUBJECT_ID, getSubject, SUBJECTS } from "./subjects";
import "./FragPanel.css";

export interface FragPanelProps {
  host: PanelHost;
  ask: AskFn;
  /** No engine: no Send, the message box is disabled and says why. */
  aiOff?: boolean;
  /** Given: a "Collapse chat" button in the header calls it. */
  onCollapse?: () => void;
  /** T8b: parts mode. The header, the thread and the composer go into these three host elements (createPortal); nothing renders where the panel is mounted. */
  parts?: PanelParts;
  /** T8b: shown in the header after the word "Frag" (Shatter: the Pause capture toggle). */
  headerExtra?: ReactNode;
  /** T8b: shown inside each answered Frag message, under the text and the shot (Shatter: Pin to Clipboard). */
  answerActions?: (answer: { text: string }) => ReactNode;
  /** T8b: read at each question. A string: the question goes without a picture (no capture), and the answer says why. */
  noPicture?: () => string | null;
}

interface PanelMessage {
  id: number;
  role: "grant" | "frag";
  text: string;
  pending?: boolean;
  error?: boolean;
  seen?: string[];
  assumed?: string[];
  shot?: { dataUrl: string; label: string };
  /** T8b: the question went without a picture, for this reason. */
  noPicture?: string;
}

/** The one line of context the prompt gets: the host's app and area, the front item, and the capture's label. */
export function contextLine(ctx: HostContext, shot: HostCapture): string {
  const parts = [`${ctx.app}, viewing area ${ctx.area}`];
  if (ctx.title) parts.push(`showing ${ctx.title}`);
  if (ctx.detail) parts.push(ctx.detail);
  parts.push(`shot labelled ${shot.label}`);
  return parts.join("; ").replace(/[\r\n]+/g, " ");
}

/** T8b: the context line of a question that goes without a picture: the host's app and area, and why there is no picture. */
export function noPictureLine(ctx: HostContext, reason: string): string {
  const parts = [`${ctx.app}, viewing area ${ctx.area}`];
  if (ctx.title) parts.push(`showing ${ctx.title}`);
  if (ctx.detail) parts.push(ctx.detail);
  parts.push(`no picture is attached to this question: ${reason}`);
  parts.push("answer from the question and the conversation only, and say that you could not see the screen");
  return parts.join("; ").replace(/[\r\n]+/g, " ");
}

const createPortal: (children: ReactNode, container: Element) => ReactPortal = reactCreatePortal;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function FragPanel({ host, ask, aiOff = false, onCollapse, parts, headerExtra, answerActions, noPicture }: FragPanelProps) {
  const [messages, setMessages] = useState<PanelMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [subjectId, setSubjectId] = useState(DEFAULT_SUBJECT_ID);
  const nextId = useRef(1);
  const list = useRef<HTMLDivElement>(null);
  const subjectLabel = useId();

  const toBottom = () => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useEffect(toBottom, [messages]);

  const settle = (id: number, patch: Partial<PanelMessage>) => setMessages((l) => l.map((m) => (m.id === id ? { ...m, ...patch, pending: false } : m)));

  const send = async () => {
    const q = draft.trim();
    if (!q || busy || aiOff) return;
    const history: HistoryLine[] = messages.filter((m) => !m.pending && !m.error).map((m) => ({ role: m.role, text: m.text }));
    const asked = { id: nextId.current++, role: "grant" as const, text: q };
    const pendingId = nextId.current++;
    setMessages((l) => [...l, asked, { id: pendingId, role: "frag", text: "", pending: true }]);
    setDraft("");
    setBusy(true);
    try {
      const id = host.activeViewingArea();
      const pack = bundledPacks.find((p) => p.id === "frag");
      if (!pack) throw new Error("Frag's standard pack is missing from this build.");
      const subject = getSubject(subjectId);
      const reason = noPicture?.() ?? null;
      if (reason !== null) {
        // T8b: no capture at all; the prompt and the answer say why.
        const prompt = buildPrompt({ pack, subject, context: noPictureLine(host.getContext(id), reason), question: q, history });
        const r = await ask({ prompt });
        settle(pendingId, { text: r.answer, seen: r.seen ?? [], assumed: r.assumed ?? [], noPicture: reason });
      } else {
        const shot = await host.capture(id);
        const ctx = host.getContext(id);
        const prompt = buildPrompt({ pack, subject, context: contextLine(ctx, shot), question: q, history });
        const r = await ask({ prompt, imagePath: shot.path });
        settle(pendingId, { text: r.answer, seen: r.seen ?? [], assumed: r.assumed ?? [], shot: { dataUrl: shot.dataUrl, label: shot.label } });
      }
    } catch (e) {
      settle(pendingId, { text: message(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  const head = (
    <div className="fragp-head">
      <FragMark size={22} />
      <span className="fragp-word">Frag</span>
      {headerExtra !== undefined && headerExtra !== null && <span className="fragp-extra">{headerExtra}</span>}
      {onCollapse && (
        <button type="button" className="fragp-collapse" aria-label="Collapse chat" title="Collapse chat" onClick={onCollapse}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      )}
    </div>
  );
  const thread = (
    <div className="fragp-list" ref={list} role="log" aria-live="polite" data-testid="chat-list">
      {messages.length === 0 ? <p className="fragp-empty">Ask Frag about the shot in the viewing area.</p> : messages.map((m) => <Message key={m.id} m={m} actions={answerActions} onShown={toBottom} />)}
    </div>
  );
  const composer = (
    <form
      className="fragp-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="fragp-subject">
        <span id={subjectLabel} className="fragp-hint">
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
        aria-label="Message"
        placeholder="Ask Frag…"
        rows={3}
        disabled={aiOff}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Not while an input method is composing (Enter then confirms the composition).
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      {aiOff && (
        <p className="fragp-hint" data-testid="ai-off">
          {AI_OFF_MESSAGE}
        </p>
      )}
      {!aiOff && (
        <div className="fragp-bar">
          <button type="submit" className="fragp-send" disabled={busy || !draft.trim()}>
            Send
          </button>
        </div>
      )}
    </form>
  );

  // T8b: parts mode. The host owns where the three elements sit; one panel, one state.
  if (parts) {
    return (
      <>
        {createPortal(head, parts.header)}
        {createPortal(thread, parts.thread)}
        {createPortal(composer, parts.composer)}
      </>
    );
  }
  return (
    // A group, not a landmark: the host decides the landmark around it (Collide's dock is an <aside>).
    <div className="fragp" role="group" data-testid="frag-panel" aria-label="Frag">
      {head}
      {thread}
      {composer}
    </div>
  );
}

function Message({ m, actions, onShown }: { m: PanelMessage; actions?: FragPanelProps["answerActions"]; onShown?: () => void }) {
  if (m.role === "grant") {
    return (
      <div className="fragp-msg grant" data-testid="msg-grant">
        <p>{m.text}</p>
      </div>
    );
  }
  const answered = !m.pending && !m.error;
  return (
    <div className={`fragp-msg frag${m.error ? " err" : ""}`} data-testid="msg-frag">
      <p>{m.pending ? "Thinking…" : m.text}</p>
      {answered && <AnswerList testId="msg-seen" title="Seen" items={m.seen} />}
      {answered && <AnswerList testId="msg-assumed" title="Assumed" items={m.assumed} />}
      {answered && m.shot && (
        <figure className="fragp-shot" data-testid="msg-shot">
          {/* The thumbnail grows the message once it has loaded: keep the newest message in view. */}
          <img src={m.shot.dataUrl} alt={`Frag saw ${m.shot.label}`} onLoad={onShown} />
          <figcaption>{m.shot.label}</figcaption>
        </figure>
      )}
      {answered && m.noPicture !== undefined && (
        <p className="fragp-nopicture" data-testid="msg-nopicture">
          {m.noPicture}
        </p>
      )}
      {answered && actions && <div className="fragp-actions">{actions({ text: m.text })}</div>}
    </div>
  );
}

function AnswerList({ testId, title, items }: { testId: string; title: string; items?: string[] }) {
  if (!items?.length) return null;
  return (
    <section className="fragp-answer" data-testid={testId}>
      <h4>{title}</h4>
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </section>
  );
}
