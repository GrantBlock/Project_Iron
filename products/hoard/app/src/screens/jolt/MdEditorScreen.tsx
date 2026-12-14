// S2b Markdown editor (H8, design/screens/Markdown.dc.html): Preview / Edit tabs, Save, a five-button toolbar
// (heading, bold, list, checkbox, link; no callouts on the phone), a plain textarea, and the messages: saved, conflict
// copy, queued offline, out of date (with Reload). The preview renders the current, unsaved text with S2a's renderer.
// Review r1: the unsaved text is kept as a draft (500 ms after the last change, and at once on Back) and comes back
// on reopen or reload; a save queued in the outbox is shown when the file is reopened, and a newer save replaces it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FileEntry } from "@hoard/netting-api";
import { getClient, onClientChange } from "../../client";
import { Icon } from "../../components/Icon";
import { crumbs, parentOf } from "../../jolt/files";
import { Markdown } from "../../jolt/markdown";
import { applyTool, clearDraft, loadText, queuedSave, readDraft, saveText, writeDraft, type Tool } from "../../jolt/mdEdit";
import { closeEditor } from "../../jolt/store";
import { session } from "../../pairing/session";

const TOOLS: { id: Tool; label: string; glyph: string }[] = [
  { id: "heading", label: "Heading", glyph: "H" },
  { id: "bold", label: "Bold", glyph: "B" },
  { id: "list", label: "List item", glyph: "•" },
  { id: "checkbox", label: "Checkbox", glyph: "[ ]" },
  { id: "link", label: "Link", glyph: "[↗]" },
];
const DRAFT_MS = 500;

type Status =
  | null
  | { kind: "saved" }
  | { kind: "conflict"; name: string }
  | { kind: "queued"; reopened: boolean }
  | { kind: "restored" }
  | { kind: "reloaded"; text: string; base: string }
  | { kind: "failed"; message: string };

const isOffline = () => {
  const c = session.get().connection;
  return (typeof navigator !== "undefined" && navigator.onLine === false) || c === "server-down" || c === "no-tailnet";
};

export function MdEditorScreen({ file: opened, fresh }: { file: FileEntry; fresh: boolean }) {
  const [file, setFile] = useState(opened);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(""); // the last loaded, saved or queued text
  const [loaded, setLoaded] = useState(fresh);
  const [loadError, setLoadError] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [outOfDate, setOutOfDate] = useState(false);
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  // Version tracking, in refs so the listeners always see the current values.
  const base = useRef(opened.etag); // the etag the text was edited from
  const serverEtag = useRef(opened.etag); // the version loaded from Netting (Discard goes back to it)
  const fileRef = useRef(opened);
  const textRef = useRef("");
  const own = useRef(new Set<string>()); // etags this phone's own saves produced
  const busy = useRef(false); // a save is on its way (or queued): events wait until it is settled
  const deferred = useRef<string[]>([]);
  const queued = useRef<string | null>(null); // the outbox item id of a queued save
  fileRef.current = file;
  textRef.current = text;

  const checkEtag = useCallback((etag: string) => {
    if (etag !== base.current && !own.current.has(etag)) setOutOfDate(true);
  }, []);
  const settleEvents = useCallback(() => {
    busy.current = false;
    const list = deferred.current;
    deferred.current = [];
    for (const e of list) checkEtag(e);
  }, [checkEtag]);

  /** The editor now edits the conflict copy (the phone's text lives there; the PC's version stays as it was). */
  const toCopy = useCallback((copy: FileEntry, body: string) => {
    void clearDraft(fileRef.current.id);
    fileRef.current = copy;
    base.current = copy.etag;
    serverEtag.current = copy.etag;
    own.current.add(copy.etag);
    deferred.current = [];
    setFile(copy);
    setSaved(body);
    setOutOfDate(false);
    setStatus({ kind: "conflict", name: copy.name });
  }, []);

  // Load: Netting's text, then a save still queued for this file, then the unsaved draft on top (review r1).
  useEffect(() => {
    if (fresh) return;
    let live = true;
    void (async () => {
      const server = await loadText(opened).catch(() => null);
      const [q, draft] = await Promise.all([queuedSave(opened.id), readDraft(opened.id)]);
      if (!live) return;
      if (!server && !q && !draft) {
        setLoadError(true);
        return;
      }
      let body = server?.text ?? "";
      if (server) {
        base.current = server.etag;
        serverEtag.current = server.etag;
      }
      if (q) {
        body = q.body;
        base.current = q.etag;
        queued.current = q.itemId;
        busy.current = true;
        setStatus({ kind: "queued", reopened: true });
      }
      setSaved(body);
      if (draft && draft.body !== body) {
        setText(draft.body);
        if (!q) {
          base.current = draft.baseEtag;
          if (server && draft.baseEtag !== server.etag) setOutOfDate(true);
        }
        setStatus({ kind: "restored" });
      } else {
        setText(body);
        if (draft) void clearDraft(opened.id);
      }
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
  }, [opened, fresh]);

  // The draft: written 500 ms after the last change, dropped when the text is clean again.
  useEffect(() => {
    if (!loaded) return;
    const id = fileRef.current.id;
    if (text === saved) {
      void clearDraft(id);
      return;
    }
    const t = window.setTimeout(() => void writeDraft({ fileId: id, baseEtag: base.current, body: text }), DRAFT_MS);
    return () => window.clearTimeout(t);
  }, [text, saved, loaded]);

  // Out of date: file.changed for the open file with an etag that is neither the base nor one of the phone's saves.
  const [gen, setGen] = useState(0);
  useEffect(() => onClientChange(() => setGen((g) => g + 1)), []);
  useEffect(
    () =>
      getClient().events.subscribe((e) => {
        if (e.type !== "file.changed" || e.data.id !== fileRef.current.id) return;
        if (busy.current) deferred.current.push(e.data.etag);
        else checkEtag(e.data.etag);
      }),
    [checkEtag, gen],
  );

  // A queued save: show what happened when the outbox sends it.
  useEffect(
    () =>
      getClient().outbox.onSettled((s) => {
        if (s.item.id !== queued.current) return;
        queued.current = null;
        const body = (s.item.payload as { body: string }).body;
        if (s.outcome === "sent") {
          const etag = (s.result as { etag: string }).etag;
          base.current = etag;
          serverEtag.current = etag;
          own.current.add(etag);
          setStatus({ kind: "saved" });
        } else if (s.outcome === "conflict") {
          toCopy(s.result as FileEntry, body);
        } else {
          setStatus({ kind: "failed", message: "Netting refused the queued save. Your text is still here." });
        }
        settleEvents();
      }),
    [gen, toCopy, settleEvents],
  );

  // Put the selection back after a toolbar edit.
  useLayoutEffect(() => {
    const sel = selection.current;
    if (!sel || !area.current) return;
    selection.current = null;
    area.current.focus();
    area.current.setSelectionRange(sel.start, sel.end);
  }, [text]);

  const dirty = loaded && text !== saved;
  const edit = (next: string) => {
    setText(next);
    if (status && status.kind !== "queued") setStatus(null);
  };

  const tool = (t: Tool) => {
    const el = area.current;
    if (!el || !loaded) return;
    const r = applyTool(t, el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length);
    selection.current = { start: r.start, end: r.end };
    edit(r.text);
  };

  const save = async (): Promise<void> => {
    const body = textRef.current;
    const f = fileRef.current;
    setSaving(true);
    busy.current = true;
    try {
      const r = await saveText(f, body, base.current, isOffline());
      if (r.kind === "retry") return save(); // the queued save landed first (new base, or the editor moved to the copy)
      if (r.kind === "saved") {
        base.current = r.etag;
        serverEtag.current = r.etag;
        own.current.add(r.etag);
        void clearDraft(f.id);
        setFile((cur) => ({ ...cur, etag: r.etag, size: new TextEncoder().encode(body).length }));
        setSaved(body);
        setOutOfDate(false);
        setStatus({ kind: "saved" });
      } else if (r.kind === "conflict") {
        toCopy(r.copy, body);
      } else if (r.kind === "queued") {
        queued.current = r.itemId;
        setSaved(body);
        setStatus({ kind: "queued", reopened: false });
        return; // events wait until the outbox settles it
      } else {
        setStatus({ kind: "failed", message: r.message });
      }
      settleEvents();
    } finally {
      setSaving(false);
    }
  };

  const reload = async () => {
    const before = { text: textRef.current, base: base.current };
    const wasDirty = dirty;
    try {
      const r = await loadText({ id: fileRef.current.id, etag: base.current });
      base.current = r.etag;
      serverEtag.current = r.etag;
      deferred.current = [];
      setText(r.text);
      setSaved(r.text);
      setOutOfDate(false);
      // The phone's text is not thrown away: Undo puts it back (with its old base, so a Save is the conflict copy).
      setStatus(wasDirty ? { kind: "reloaded", ...before } : null);
    } catch {
      setStatus({ kind: "failed", message: "Netting did not answer, so the newer version could not be loaded." });
    }
  };

  const undoReload = (s: { text: string; base: string }) => {
    base.current = s.base;
    setText(s.text);
    setOutOfDate(s.base !== serverEtag.current);
    setStatus(null);
  };

  const discardDraft = () => {
    void clearDraft(fileRef.current.id);
    if (!queued.current) base.current = serverEtag.current;
    setText(saved);
    setOutOfDate(false);
    setStatus(null);
  };

  /** Back never loses text: unsaved changes go to the draft at once (the preview says so; reopening restores them). */
  const back = async () => {
    if (dirty) await writeDraft({ fileId: fileRef.current.id, baseEtag: base.current, body: textRef.current });
    closeEditor(fileRef.current);
  };

  const where = crumbs(parentOf(file.path))
    .map((c) => c.name)
    .join(" / ");

  return (
    <section className="screen md-editor" data-testid="screen-md-editor" aria-labelledby="md-title">
      <header className="md-editor__head">
        <button type="button" className="md-editor__back" data-testid="md-back" aria-label="Back" onClick={() => void back()}>
          <Icon name="back" size={22} strokeWidth={2} />
        </button>
        <div className="md-editor__names">
          <h1 id="md-title" className="md-editor__title" data-testid="md-title">
            {file.name}
          </h1>
          <p className="md-editor__meta">{where}</p>
        </div>
      </header>

      <div className="md-editor__bar">
        <div className="segmented md-editor__tabs" role="tablist" aria-label="View">
          {(["preview", "edit"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`md-tab-${t}`}
              aria-controls={`md-panel-${t}`}
              aria-selected={tab === t}
              className="segmented__tab"
              data-testid={`md-tab-${t}`}
              onClick={() => setTab(t)}
            >
              {t === "preview" ? "Preview" : "Edit"}
            </button>
          ))}
        </div>
        <button type="button" className="md-editor__save" data-testid="md-save" disabled={!dirty || saving} onClick={() => void save()}>
          Save
        </button>
      </div>

      {outOfDate ? (
        <div className="md-banner md-banner--warn" data-testid="md-out-of-date" role="status">
          <div className="md-banner__text">
            <strong>Out of date</strong>
            <span>A PC saved a newer version while you edited. Reload shows it; Undo then puts your text back.</span>
          </div>
          <button type="button" className="md-banner__reload" data-testid="md-reload" onClick={() => void reload()}>
            Reload
          </button>
        </div>
      ) : null}
      {status?.kind === "saved" ? (
        <p className="md-banner" data-testid="md-saved" role="status">
          Saved · now the current version on your PCs
        </p>
      ) : status?.kind === "conflict" ? (
        <p className="md-banner md-banner--warn" data-testid="md-conflict" role="status">
          This file changed on a PC while you edited. Nothing was overwritten: yours is saved as {status.name}.
        </p>
      ) : status?.kind === "queued" ? (
        <p className="md-banner" data-testid="md-queued" role="status">
          {status.reopened ? "Waiting to send · " : "Offline · "}your save is queued and goes to Netting when the phone is back online.
        </p>
      ) : status?.kind === "restored" ? (
        <div className="md-banner" data-testid="md-restored" role="status">
          <span className="md-banner__text">Restored unsaved changes from this phone.</span>
          <button type="button" className="md-banner__reload" data-testid="md-discard" onClick={discardDraft}>
            Discard
          </button>
        </div>
      ) : status?.kind === "reloaded" ? (
        <div className="md-banner" role="status">
          <span className="md-banner__text">Showing the PC's version. Undo puts your text back.</span>
          <button type="button" className="md-banner__reload" data-testid="md-undo-reload" onClick={() => undoReload(status)}>
            Undo
          </button>
        </div>
      ) : status?.kind === "failed" ? (
        <p className="md-banner md-banner--warn" role="alert">
          {status.message}
        </p>
      ) : null}
      {loadError ? (
        <p className="md-banner md-banner--warn" role="alert">
          Netting did not answer, and this file is not saved on the phone yet.
        </p>
      ) : null}

      <div className="md-editor__edit" id="md-panel-edit" role="tabpanel" aria-labelledby="md-tab-edit" hidden={tab !== "edit"}>
        <div className="md-editor__tools" role="toolbar" aria-label="Formatting">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="md-editor__tool"
              data-testid={`md-tool-${t.id}`}
              aria-label={t.label}
              disabled={!loaded}
              onMouseDown={(e) => e.preventDefault()} // keep the textarea's selection
              onClick={() => tool(t.id)}
            >
              <span aria-hidden="true">{t.glyph}</span>
            </button>
          ))}
        </div>
        <label htmlFor="md-text" className="visually-hidden">
          Markdown text
        </label>
        <textarea
          id="md-text"
          ref={area}
          className="md-editor__text"
          data-testid="md-editor"
          value={text}
          readOnly={!loaded}
          spellCheck
          autoCapitalize="sentences"
          onChange={(e) => edit(e.target.value)}
        />
      </div>
      {tab === "preview" ? (
        <article className="md md-editor__preview" data-testid="md-preview" id="md-panel-preview" role="tabpanel" aria-labelledby="md-tab-preview">
          <Markdown source={text} />
        </article>
      ) : null}
    </section>
  );
}
