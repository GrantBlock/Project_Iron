// H12 Talk through (netting VOICE.md, Modes): Push to talk (hold, speak, release; the agent answers as text, like a
// chat) and Call (hands-free, spoken, interruptible by talking over the agent; the screen shows its state). The
// transcript is text in both modes. Full screen of its own; End returns to the Frag thread or .md preview.
import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { VoiceMode } from "@hoard/netting-api";
import { Icon } from "../components/Icon";
import { endTalk, holdEnd, holdStart, switchMode, type TalkData } from "../talk/store";

const ROLE_LABEL = { issue: "Issue", options: "Options", user: "You", agent: "Netting" } as const;
const CALL_TEXT = { listening: "Listening", speaking: "Speaking", interrupted: "Interrupted" } as const;

export function TalkScreen({ d, onEnd }: { d: TalkData; onEnd: () => void }) {
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight; // newest at the bottom
  }, [d.turns.length]);
  const denied = d.state === "denied";
  const live = d.sessionId !== null && d.state !== "failed" && d.state !== "lost";
  const call = d.mode === "call";
  const callState = d.state === "listening" || d.state === "speaking" || d.state === "interrupted" ? d.state : "listening";
  const end = () => {
    endTalk();
    onEnd();
  };
  const mode = (m: VoiceMode) => void switchMode(m);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    holdStart();
  };
  const key = (e: KeyboardEvent<HTMLButtonElement>, on: boolean) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (on && !e.repeat) holdStart();
    else if (!on) holdEnd();
  };
  const holdText = d.state === "recording" ? "Release to send" : d.state === "connecting" ? "Connecting…" : "Hold to talk";

  return (
    <section className="talk" data-testid="screen-talk" aria-labelledby="talk-title">
      <header className="talk__bar">
        <div className="talk__heading">
          <h1 id="talk-title" className="talk__title">
            Talk through
          </h1>
          <p className="talk__context">{d.title}</p>
        </div>
        <button type="button" className="talk__end" data-testid="talk-end" onClick={end}>
          End
        </button>
      </header>
      <div className="talk__modes" role="group" aria-label="Mode">
        <button type="button" className="talk__mode" data-testid="talk-mode-push" aria-pressed={!call} disabled={!live} onClick={() => mode("push_to_talk")}>
          Push to talk
        </button>
        <button type="button" className="talk__mode" data-testid="talk-mode-call" aria-pressed={call} disabled={!live} onClick={() => mode("call")}>
          Call
        </button>
      </div>
      {denied ? (
        <p className="talk__notice" data-testid="talk-mic-denied" role="alert">
          Hoard can't use the microphone. Allow it for this site in the browser's settings, then start again.
        </p>
      ) : d.notice ? (
        <p className="talk__notice" role="alert">
          {d.notice}
        </p>
      ) : null}
      <ol className="talk__transcript" data-testid="talk-transcript" ref={list} aria-live="polite">
        {d.turns.map((t) => (
          <li key={t.id} className={`talk-turn talk-turn--${t.role}`} data-testid="talk-turn" data-role={t.role} data-id={t.id}>
            <span className="talk-turn__who">{ROLE_LABEL[t.role]}</span>
            <span className="talk-turn__text">{t.text}</span>
          </li>
        ))}
      </ol>
      <footer className="talk__foot">
        {call ? (
          <p className="talk__call" data-testid="talk-call-state" data-state={callState} role="status">
            <span className="talk__call-dot" aria-hidden="true" />
            {CALL_TEXT[callState]}
            <span className="talk__call-hint">{callState === "speaking" ? " · talk to interrupt" : ""}</span>
          </p>
        ) : (
          <button
            type="button"
            className="talk__hold"
            data-testid="talk-hold"
            data-state={d.state === "recording" ? "recording" : "idle"}
            disabled={denied || !live || (d.state !== "ready" && d.state !== "recording")}
            onPointerDown={down}
            onPointerUp={holdEnd}
            onPointerCancel={holdEnd}
            onKeyDown={(e) => key(e, true)}
            onKeyUp={(e) => key(e, false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <Icon name="mic" size={22} strokeWidth={2} />
            <span>{holdText}</span>
          </button>
        )}
      </footer>
    </section>
  );
}
