import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { FragItem } from "@hoard/netting-api";
import { Icon } from "../components/Icon";
import { attachmentPath, closeThread, fragStore, isAudio, loadAudio, openThread, removeFailed, retry, streamsOf, type FragData, type LocalItem } from "../frag/store";
import { Markdown } from "../jolt/markdown";
import { asOfTime, whenText } from "../home/format";
import { startTalk, useTalkAvailable } from "../talk/store";

export type FragProps = {
  /** The session whose thread is open (route `/hoard/frag/<id>`), or none for the list. */
  sessionId?: string;
  open: (id: string) => void;
  back: () => void;
  offline: boolean;
  deviceName: string | null;
};

/** S3 Frag (H6): the session list, or one session's thread (newest at the bottom). No New session (OPEN-18). */
export function FragScreen({ sessionId, open, back, offline, deviceName }: FragProps) {
  const d = useSyncExternalStore(fragStore.subscribe, fragStore.get);
  const thread = sessionId ? d.threads[sessionId] : undefined;
  // An id Netting does not know (or one not in the list while there is nothing for it): show the list.
  const unknown = !!sessionId && (thread?.missing === true || (d.sessions !== null && !d.sessions.some((s) => s.id === sessionId) && !thread?.items.length && thread?.loaded === true));
  useEffect(() => {
    if (!sessionId || unknown) return;
    openThread(sessionId);
    return () => closeThread(sessionId);
  }, [sessionId, unknown]);
  useEffect(() => {
    if (unknown) back();
  }, [unknown, back]);

  return (
    <section className="screen screen--frag" data-testid="screen-frag" aria-label="Frag">
      {sessionId && !unknown ? (
        <FragThread id={sessionId} d={d} onBack={back} offline={offline} deviceName={deviceName} />
      ) : (
        <SessionList d={d} open={open} offline={offline} />
      )}
    </section>
  );
}

function SessionList({ d, open, offline }: { d: FragData; open: (id: string) => void; offline: boolean }) {
  return (
    <>
      <h1 className="frag-heading">Sessions</h1>
      {offline && d.sessions !== null ? <p className="home-asof">Saved on this phone · as of {asOfTime(d.sessionsAsOf)}</p> : null}
      <ul className="frag-list" data-testid="frag-session-list">
        {(d.sessions ?? []).map((s) => (
          <li key={s.id}>
            <button type="button" className="frag-row" data-testid="frag-session-row" data-session-id={s.id} onClick={() => open(s.id)}>
              <span className="frag-row__title" data-testid="frag-session-title">
                {s.title}
              </span>
              <span className="frag-row__meta" data-testid="frag-session-meta">
                {whenText(s.updatedAt) || "No activity yet"}
              </span>
            </button>
          </li>
        ))}
        {d.sessions !== null && d.sessions.length === 0 ? <li className="home-empty">No Frag sessions yet. Start one in Frag on a computer.</li> : null}
        {d.sessions === null ? <li className="home-empty">{offline ? "Nothing saved on this phone yet." : "Loading…"}</li> : null}
      </ul>
    </>
  );
}

type Row = {
  key: string;
  kind: FragItem["kind"];
  body: string;
  who: string;
  state?: "pending" | "sent" | "failed";
  id?: string;
  attachments: { id?: string; name: string }[];
  /** H11: audio clips (one player each, the transcript under it). */
  audio: Audio[];
  /** Local items: the outbox/idempotency key (Retry, Remove) and why it failed. */
  localKey?: string;
  error?: string;
};

/** H11: one audio attachment: where it plays from, and its transcription's state. */
type Audio = { key: string; id?: string; mime: string; url: string | null; transcript: "none" | "offline" | "waiting" | "running" | "done" | "failed"; text?: string };

function audioOf(d: FragData, i: FragItem, offline: boolean, mine: boolean): Audio[] {
  return i.attachments.filter(isAudio).map((a) => {
    const t = d.transcripts[attachmentPath(a)];
    const transcript: Audio["transcript"] = !t ? "none" : t.state === "queued" ? (offline ? "offline" : "waiting") : t.state;
    return { key: a.id, id: a.id, mime: a.mime, url: d.audioUrls[a.id] ?? null, transcript: mine || t ? transcript : "none", text: t?.text };
  });
}

function who(kind: FragItem["kind"], from: string) {
  if (kind === "note") return `Note · from ${from}`;
  if (kind === "message") return `You · ${from}`;
  if (kind === "answer") return "Frag";
  return "Capture";
}

function rows(d: FragData, id: string, deviceName: string | null, offline: boolean): Row[] {
  const server: Row[] = (d.threads[id]?.items ?? []).map((i) => {
    const mine = (i.kind === "note" || i.kind === "message") && (d.sent[i.id] || (deviceName !== null && i.fromDevice === deviceName));
    return {
      key: i.id,
      id: i.id,
      kind: i.kind,
      body: i.body,
      who: who(i.kind, i.fromDevice),
      state: mine ? "sent" : undefined,
      attachments: i.attachments.filter((a) => !isAudio(a)).map((a) => ({ id: a.id, name: a.name })),
      audio: audioOf(d, i, offline, !!mine),
    };
  });
  const local: Row[] = d.locals
    .filter((l: LocalItem) => l.sessionId === id)
    .map((l) => ({
      key: `local-${l.key}`,
      localKey: l.key,
      error: l.error,
      kind: l.kind,
      body: l.body,
      who: who(l.kind, l.fromDevice),
      state: l.state,
      attachments: l.photos.map((name) => ({ name })),
      audio: l.audio ? [{ key: `local-${l.key}-audio`, mime: "", url: l.audio.url, transcript: l.state === "failed" ? "none" : offline ? "offline" : "waiting" }] : [],
    }));
  return [...server, ...local];
}

function FragThread({ id, d, onBack, offline, deviceName }: { id: string; d: FragData; onBack: () => void; offline: boolean; deviceName: string | null }) {
  const thread = d.threads[id];
  const title = d.sessions?.find((s) => s.id === id)?.title ?? thread?.session?.title ?? "";
  const summary = thread?.session?.summary ?? d.sessions?.find((s) => s.id === id)?.summary;
  const list = rows(d, id, deviceName, offline);
  const streams = streamsOf(d.streams, id);
  const streamLen = streams.reduce((n, x) => n + x.text.length, 0);
  const ref = useRef<HTMLDivElement>(null);
  // Opens at the newest item, and follows new items and the streaming answer.
  useLayoutEffect(() => {
    const main = ref.current?.closest(".shell__main");
    if (main) main.scrollTop = main.scrollHeight;
  }, [list.length, streamLen, streams.length, id]);
  const talk = useTalkAvailable(); // AI rule: removed with no host (H12)
  const meta = thread?.fromCache || offline ? `Saved on this phone · as of ${asOfTime(thread?.asOf ?? null)}` : null;
  return (
    <div className="frag-thread" data-testid="frag-thread" ref={ref}>
      <header className="frag-thread__header">
        <button type="button" className="frag-thread__back" data-testid="frag-back" aria-label="Back to sessions" onClick={onBack}>
          <Icon name="back" size={22} strokeWidth={2} />
        </button>
        <div className="frag-thread__heading">
          <h1 className="frag-thread__title" data-testid="frag-thread-title">
            {title}
          </h1>
          {meta ? <p className="frag-thread__meta">{meta}</p> : null}
        </div>
        {talk ? (
          <button type="button" className="talk-entry" data-testid="frag-talk-through" onClick={() => void startTalk({ kind: "frag", sessionId: id }, title)}>
            <Icon name="mic" size={18} strokeWidth={2} />
            <span>Talk through</span>
          </button>
        ) : null}
      </header>
      {summary ? (
        <p className="frag-summary" data-testid="frag-summary">
          <span className="frag-summary__label">Summary</span> {summary}
        </p>
      ) : null}
      <ol className="frag-items">
        {list.map((r) => (
          <li
            key={r.key}
            className={`frag-item frag-item--${r.kind}`}
            data-testid="frag-item"
            data-kind={r.kind}
            {...(r.id ? { "data-id": r.id } : {})}
            {...(r.state ? { "data-state": r.state } : {})}
          >
            <span className="frag-item__who" data-testid="frag-item-who">
              {r.who}
              {r.state === "pending" ? " · waiting to send" : r.state === "failed" ? " · not sent" : ""}
            </span>
            {r.attachments.length ? (
              <span className="frag-item__attachments">
                {r.attachments.map((a, i) => (
                  <span key={a.id ?? `${a.name}-${i}`} className="frag-item__attachment" data-testid="frag-item-attachment" {...(a.id ? { "data-upload-id": a.id } : {})}>
                    {a.name}
                  </span>
                ))}
              </span>
            ) : null}
            {r.audio.map((a) => (
              <AudioClip key={a.key} a={a} />
            ))}
            {r.body ? (
              <div className="frag-item__body frag-item__body--md">
                <Markdown source={r.body} />
              </div>
            ) : null}
            {r.state === "failed" && r.localKey ? (
              <div className="frag-item__failed" role="alert">
                <span data-testid="frag-item-error">{r.error ?? "Not sent."}</span>
                <span className="frag-item__actions">
                  <button type="button" className="frag-item__action" data-testid="frag-item-retry" onClick={() => void retry(r.localKey!)}>
                    Retry
                  </button>
                  <button type="button" className="frag-item__action" data-testid="frag-item-remove" onClick={() => void removeFailed(r.localKey!)}>
                    Remove
                  </button>
                </span>
              </div>
            ) : null}
          </li>
        ))}
        {streams.map((x) => (
          <li key={`stream-${x.itemId}`} className="frag-item frag-item--answer" data-testid="frag-streaming" data-item-id={x.itemId}>
            <span className="frag-item__who">Frag</span>
            <div className="frag-item__body" data-testid="frag-streaming-text" aria-live="off">
              {x.text}
            </div>
          </li>
        ))}
      </ol>
      <p className="visually-hidden" role="status">
        {streams.length ? "Frag is answering" : ""}
      </p>
      {thread && thread.loaded && list.length === 0 && !streams.length ? <p className="home-empty">Nothing in this session yet.</p> : null}
    </div>
  );
}

/** H11: an audio attachment (a player) with its transcription state under it. The transcript is plain text. */
function AudioClip({ a }: { a: Audio }) {
  const { id, mime, url } = a;
  useEffect(() => {
    if (!url && id) void loadAudio({ id, mime });
  }, [url, id, mime]);
  return (
    <>
      <div className="frag-item__audio" data-testid="frag-item-audio">
        <audio className="frag-item__player" controls preload="metadata" src={url ?? undefined} aria-label="Audio note" />
      </div>
      {a.transcript === "offline" ? (
        <p className="frag-item__transcript-state" data-testid="frag-transcript-offline">
          Transcription needs Netting. It starts when this phone reaches the host again.
        </p>
      ) : a.transcript === "waiting" ? (
        <p className="frag-item__transcript-state">Waiting to transcribe…</p>
      ) : a.transcript === "running" ? (
        <p className="frag-item__transcript-state" data-testid="frag-transcribing">
          Transcribing...
        </p>
      ) : a.transcript === "done" ? (
        <p className="frag-item__transcript" data-testid="frag-transcript">
          {a.text ?? ""}
        </p>
      ) : a.transcript === "failed" ? (
        <p className="frag-item__transcript-state">Transcription failed. The recording is kept.</p>
      ) : null}
    </>
  );
}
