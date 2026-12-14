// S2 Jolt (H5): segmented Files / Clipboard (design/screens/Shared.dc.html). Files: breadcrumb, search in folder,
// Upload photo, New .md (H8: name prompt, then S2b), rows (folders first; .jolt / .zip open like folders). Clipboard: Pinned
// and Recent with source PC and app; masked clips never show their content. A file opens S2a; Upload photo opens S2c.
// No rename, move or delete (Run 1, A). H9 (Stretch): "Send a clip" on the Clipboard segment (text area, Paste where
// the browser can read the clipboard) sends through the outbox; the clip shows in Recent tagged from this phone.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FileEntry } from "@hoard/netting-api";
import { getClient } from "../../client";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { clipText, crumbs, kindLabel, listClips, listFolder, parentOf, prefetchChildren, recentListing, rowKind, type Listing, type SafeClip } from "../../jolt/files";
import { checkMdName, createMd } from "../../jolt/mdEdit";
import { canPaste, checkClip, CLIP_MAX_CHARS, sendClip, type SendResult } from "../../jolt/sendClip";
import { session } from "../../pairing/session";
import { jolt, openEditor, openFolder, openPreview, openUpload, setSegment } from "../../jolt/store";
import { MdEditorScreen } from "./MdEditorScreen";
import { PreviewScreen } from "./PreviewScreen";
import { UploadScreen } from "./UploadScreen";
import "./jolt.css";

export function JoltScreen() {
  const v = useSyncExternalStore(jolt.subscribe, jolt.get);
  if (v.uploading) return <UploadScreen view={v} />;
  if (v.editor) return <MdEditorScreen key={v.editor.file.id} file={v.editor.file} fresh={v.editor.from === "folder"} />;
  if (v.preview) return <PreviewScreen file={v.preview} />;
  return (
    <section className="screen jolt" data-testid="screen-jolt" aria-labelledby="jolt-heading">
      <h1 id="jolt-heading" className="jolt__title">
        Shared
      </h1>
      <div className="segmented" role="tablist" aria-label="Jolt">
        {(["files", "clipboard"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            id={`jolt-tab-${s}`}
            aria-controls={`jolt-panel-${s}`}
            aria-selected={v.segment === s}
            className="segmented__tab"
            data-testid={`jolt-segment-${s}`}
            onClick={() => setSegment(s)}
          >
            {s === "files" ? "Files" : "Clipboard"}
          </button>
        ))}
      </div>
      {v.segment === "files" ? <FilesView key={v.path} path={v.path} /> : <ClipboardView />}
    </section>
  );
}

export function when(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

const asOfText = (l: { asOf: number; fromCache: boolean }) =>
  l.fromCache ? `Saved copy · as of ${new Date(l.asOf).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : null;

/** Re-read when Netting says a file changed (SSE), while this view is open. */
function useFileChanges(onChange: () => void, type: "file.changed" | "clip") {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(
    () =>
      getClient().events.subscribe((e) => {
        if (type === "clip" ? e.type.startsWith("clip.") : e.type === type) cb.current();
      }),
    [type],
  );
}

function FilesView({ path }: { path: string }) {
  const [q, setQ] = useState("");
  // A folder seen this session shows at once (and is read again below).
  const [list, setList] = useState<Listing | null>(() => recentListing(path));
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const [naming, setNaming] = useState(false);
  const seq = useRef(0);
  useFileChanges(() => setTick((t) => t + 1), "file.changed");

  useEffect(() => {
    const n = ++seq.current;
    const text = q.trim();
    const t = window.setTimeout(
      () => {
        listFolder(path, text).then(
          (l) => {
            if (n !== seq.current) return;
            setList(l);
            setError(false);
            if (!text) prefetchChildren(l.items);
          },
          () => {
            if (n !== seq.current) return;
            const stale = text ? null : recentListing(path); // keep showing what was seen this session
            setList(stale);
            setError(!stale);
          },
        );
      },
      text ? 200 : 0,
    );
    return () => window.clearTimeout(t);
  }, [path, q, tick]);

  const parts = crumbs(path);
  return (
    <div className="jolt-files" id="jolt-panel-files" role="tabpanel" aria-labelledby="jolt-tab-files">
      <nav className="breadcrumb" aria-label="Folder" data-testid="jolt-breadcrumb">
        {parts.map((c, i) => (
          <span key={c.path} className="breadcrumb__item">
            {i > 0 ? (
              <span className="breadcrumb__sep" aria-hidden="true">
                /
              </span>
            ) : null}
            <button
              type="button"
              className="breadcrumb__segment"
              data-testid="breadcrumb-segment"
              data-path={c.path}
              aria-current={i === parts.length - 1 ? "location" : undefined}
              onClick={() => openFolder(c.path)}
            >
              {c.name}
            </button>
          </span>
        ))}
      </nav>
      <label className="search">
        <Icon name="search" size={18} strokeWidth={2} />
        <span className="visually-hidden">Search this folder</span>
        <input type="search" data-testid="jolt-search" placeholder="Search this folder" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
      </label>
      <div className="jolt-actions">
        <button type="button" className="jolt-action jolt-action--primary" data-testid="jolt-upload-button" onClick={openUpload}>
          <Icon name="camera" size={18} strokeWidth={2} />
          <span>Upload photo</span>
        </button>
        <button type="button" className="jolt-action" data-testid="jolt-new-md" aria-expanded={naming} onClick={() => setNaming(true)}>
          <Icon name="plus" size={18} strokeWidth={2} />
          <span>New .md</span>
        </button>
      </div>
      {naming ? <NewMdPrompt folder={path} taken={(list?.items ?? []).filter((f) => f.path === `${path}/${f.name}`).map((f) => f.name)} onClose={() => setNaming(false)} /> : null}
      {list && asOfText(list) ? <p className="jolt-asof">{asOfText(list)}</p> : null}
      {error ? (
        <EmptyState icon="folder" title="Can't load">
          Netting did not answer, and this folder has no saved copy on the phone yet.
        </EmptyState>
      ) : list && list.items.length === 0 ? (
        <EmptyState icon="folder" title={q.trim() ? "No matches" : "Empty"}>
          {q.trim() ? "Nothing in this folder matches that search." : "Nothing in this folder yet."}
        </EmptyState>
      ) : (
        <ul className="file-list" aria-busy={!list}>
          {(list?.items ?? []).map((f) => (
            <li key={f.id}>
              <FileRow f={f} folder={path} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** New .md: a name (".md" added unless it ends so), then the file is created at once and opens in S2b. */
function NewMdPrompt({ folder, taken, onClose }: { folder: string; taken: string[]; onClose: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = checkMdName(name, taken);
  const full = check.name;
  const create = async () => {
    if (!full || busy) return;
    setBusy(true);
    setError(null);
    try {
      const f = await createMd(folder, full);
      openEditor(f, "folder");
    } catch {
      setError("Netting did not answer, so the file was not created. Try again when the phone is back online.");
      setBusy(false);
    }
  };
  return (
    <form
      className="new-md"
      role="dialog"
      aria-label="New Markdown file"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label className="new-md__label" htmlFor="new-md-name">
        Name of the new file
      </label>
      <input
        id="new-md-name"
        className="new-md__input"
        data-testid="new-md-name"
        aria-describedby="new-md-hint"
        aria-invalid={check.error ? true : undefined}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="meeting-notes"
        autoFocus
        autoComplete="off"
        enterKeyHint="done"
      />
      <p className="new-md__hint" id="new-md-hint" data-testid="new-md-hint" role={check.error ? "alert" : undefined}>
        {check.error ?? (full ? `Creates ${full} in this folder now.` : ".md is added for you.")}
      </p>
      {error ? (
        <p className="new-md__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="new-md__actions">
        <button type="button" className="jolt-action" data-testid="new-md-cancel" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="jolt-action jolt-action--primary" data-testid="new-md-create" disabled={!full || busy}>
          Create
        </button>
      </div>
    </form>
  );
}

function FileRow({ f, folder }: { f: FileEntry; folder: string }) {
  const kind = rowKind(f);
  const where = parentOf(f.path) !== folder ? parentOf(f.path).slice(folder.length + 1) : null; // a search hit below
  const meta = kind === "folder" ? "Folder" : [where, f.modifiedBy, when(f.modifiedAt)].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      className="file-row"
      data-testid="file-row"
      data-name={f.name}
      data-path={f.path}
      data-kind={kind}
      onClick={() => (kind === "file" ? openPreview(f) : openFolder(f.path))}
    >
      <span className="file-row__kind" data-testid="file-kind">
        {kindLabel(f)}
      </span>
      <span className="file-row__text">
        <span className="file-row__name">{f.name}</span>
        <span className="file-row__meta">{meta}</span>
      </span>
    </button>
  );
}

function ClipboardView() {
  const [clips, setClips] = useState<{ items: SafeClip[]; asOf: number; fromCache: boolean } | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  useFileChanges(() => setTick((t) => t + 1), "clip");
  const me = useSyncExternalStore(session.subscribe, () => session.get().deviceName);
  // A clip sent from the outbox (now or on reconnect) is read back with the list.
  useEffect(() => getClient().outbox.onChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    let live = true;
    listClips().then(
      (c) => live && (setClips(c), setError(false)),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, [tick]);

  const compose = <ClipCompose onSent={() => setTick((t) => t + 1)} />;
  if (error && !clips) {
    return (
      <div className="clips" id="jolt-panel-clipboard" role="tabpanel" aria-labelledby="jolt-tab-clipboard">
        {compose}
        <EmptyState icon="copy" title="Can't load">
          Netting did not answer, and there is no saved copy of the clipboard on the phone yet.
        </EmptyState>
      </div>
    );
  }
  const items = clips?.items ?? [];
  const groups = [
    { id: "pinned", label: "Pinned", clips: items.filter((c) => c.pinned) },
    { id: "recent", label: "Recent", clips: items.filter((c) => !c.pinned) },
  ];
  return (
    <div className="clips" id="jolt-panel-clipboard" role="tabpanel" aria-labelledby="jolt-tab-clipboard" aria-busy={!clips}>
      {compose}
      {clips && asOfText(clips) ? <p className="jolt-asof">{asOfText(clips)}</p> : null}
      {groups.map((g) => (
        <section key={g.id} className="clip-group" data-testid={`clip-group-${g.id}`} aria-label={g.label}>
          <h2 className="clip-group__label">{g.label}</h2>
          {clips && g.clips.length === 0 ? <p className="clip-group__empty">No {g.label.toLowerCase()} clips.</p> : null}
          {g.clips.map((c) => (
            <ClipRow key={c.id} c={c} fromPhone={!!me && c.sourcePC === me} />
          ))}
        </section>
      ))}
    </div>
  );
}

/** Copy the clip's full text (GET /jolt/clips/{id}, review r1). Where the browser takes a promised ClipboardItem
 *  (Safari needs the write to start inside the tap), the text is fetched inside it; else fetched, then written. */
async function copyClip(c: SafeClip): Promise<void> {
  const clip = navigator.clipboard;
  if (!clip) throw new Error("No clipboard");
  const text = clipText(c);
  if (typeof ClipboardItem !== "undefined" && typeof clip.write === "function") {
    try {
      await clip.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]);
      return;
    } catch {
      // fall through to writeText
    }
  }
  await clip.writeText(await text);
}

const STATUS_TEXT: Record<Exclude<SendResult, "rejected">, string> = {
  sent: "Sent to the Shared clipboard.",
  queued: "Offline · queued. It will send when Netting is back.",
};

/** H9: the "Send a clip" button and its inline panel. */
function ClipCompose({ onSent }: { onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Exclude<SendResult, "rejected"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paste] = useState(canPaste);
  const sending = useRef(false);

  if (!open) {
    return (
      <button type="button" className="jolt-action jolt-action--primary clip-send-open" data-testid="clip-send-open" onClick={() => setOpen(true)}>
        <Icon name="send" size={18} strokeWidth={2} />
        <span>Send a clip</span>
      </button>
    );
  }

  const empty = !text.trim();
  const send = async () => {
    if (sending.current) return; // a double tap sends once
    const c = checkClip(text);
    if (!c.ok) {
      setStatus(null);
      setError(c.why === "too-long" ? `Too long: a clip can be up to 64 KB (${CLIP_MAX_CHARS.toLocaleString()} characters). Nothing was sent.` : null);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const r = await sendClip(c.text);
      if (r === "rejected") {
        setError("Netting refused this clip. It was not sent.");
      } else {
        setText("");
        setStatus(r);
        if (r === "sent") onSent();
      }
    } catch {
      setError("This clip could not be saved on the phone. Try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const doPaste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) {
        setText(t);
        setError(null);
        setStatus(null);
      }
    } catch {
      setError("The phone did not allow reading its clipboard.");
    }
  };

  return (
    <form
      className="clip-compose"
      data-testid="clip-compose"
      aria-label="Send a clip"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label className="clip-compose__label" htmlFor="clip-input">
        Send a clip to the Shared clipboard
      </label>
      <textarea
        id="clip-input"
        className="clip-compose__input"
        data-testid="clip-input"
        rows={3}
        value={text}
        placeholder="Type or paste text"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "clip-error" : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
          setStatus(null);
        }}
      />
      <div className="clip-compose__actions">
        {paste ? (
          <button type="button" className="jolt-action" data-testid="clip-paste" onClick={() => void doPaste()}>
            <Icon name="copy" size={18} strokeWidth={2} />
            <span>Paste</span>
          </button>
        ) : null}
        <button type="button" className="jolt-action" data-testid="clip-cancel" onClick={() => setOpen(false)}>
          <span>Close</span>
        </button>
        <button type="submit" className="jolt-action jolt-action--primary" data-testid="clip-send" disabled={empty || busy}>
          <Icon name="send" size={18} strokeWidth={2} />
          <span>{busy ? "Sending" : "Send"}</span>
        </button>
      </div>
      {error ? (
        <p className="clip-compose__error" id="clip-error" data-testid="clip-error" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <p className="clip-compose__status" data-testid="clip-status" data-state={status} role="status">
          {STATUS_TEXT[status]}
        </p>
      ) : null}
    </form>
  );
}

function ClipRow({ c, fromPhone }: { c: SafeClip; fromPhone: boolean }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const t = window.setTimeout(() => setStatus("idle"), 1600);
    return () => window.clearTimeout(t);
  }, [status]);
  const copy = () => {
    if (c.masked) return; // never fetched, never copied
    void copyClip(c).then(
      () => setStatus("copied"),
      () => setStatus("failed"),
    );
  };
  // A clip from this phone has origin = sourcePC = its name: say it once, and that it came from here.
  const source = fromPhone ? `${c.sourcePC} · this phone` : `${c.sourcePC} · ${c.sourceApp}`;
  return (
    <div className="clip-row" data-testid="clip-row" data-id={c.id} data-masked={c.masked ? "true" : "false"} data-from-phone={fromPhone ? "true" : "false"}>
      {c.masked ? (
        <span className="clip-row__text clip-row__text--masked" data-testid="clip-text">
          Masked clip · content hidden
        </span>
      ) : (
        <button type="button" className="clip-row__text" data-testid="clip-text" onClick={copy}>
          {c.text}
        </button>
      )}
      <div className="clip-row__foot">
        <span className="clip-row__source" data-testid="clip-source">
          {source}
          {when(c.createdAt) ? ` · ${when(c.createdAt)}` : ""}
        </span>
        <button
          type="button"
          className="clip-row__copy"
          data-testid="clip-copy"
          data-state={status}
          disabled={c.masked}
          aria-label={c.masked ? "Masked clip, cannot be copied" : status === "copied" ? "Copied" : "Copy"}
          onClick={copy}
        >
          <span aria-hidden="true">{c.masked ? "Hidden" : status === "copied" ? "Copied" : status === "failed" ? "Failed" : "Copy"}</span>
        </button>
      </div>
      <span className="visually-hidden" role="status">
        {status === "copied" ? "Copied to the clipboard" : status === "failed" ? "Couldn't copy" : ""}
      </span>
    </div>
  );
}
