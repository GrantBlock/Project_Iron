// SPDX-License-Identifier: AGPL-3.0-only
// The right sidebar (T6, RightPanel.dc.html in the spec's structure, ISSUES 47): Outline, Backlinks, Tags · Properties and
// AI notes as four collapsible sections (T1's headers), each one's state kept per device. Ids: test/T6-CONTRACT.md.
import { useEffect, useState, type KeyboardEvent } from "react";
import type { Tab, Workspace } from "../editor/workspace";
import { bodyLineOffset, FRONT_MATTER_REFUSAL, frontMatterBroken } from "../editor/workspace";
import { collectTags, parseHeadings } from "../model";
import type { Sidebar } from "../sidebar/sidebar";
import type { Integrations } from "../integrations/controller";
import { ClipsSection } from "../integrations/ClipsSection";
import type { AiController } from "../ai/controller";
import { AiNotesSection } from "../ai/AiNotesSection";
import "../ai/ai.css";
import { onExpandSection, type SectionId } from "./panelSections";
import "./rightPanel.css";

const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "outline", label: "Outline" },
  { id: "backlinks", label: "Backlinks" },
  { id: "tags-properties", label: "Tags · Properties" },
  { id: "ai-notes", label: "AI notes" },
];
const KEY = "distill.rightPanel";
/** (A) A note open: Outline, Backlinks, Tags · Properties expanded, AI notes collapsed. */
const DEFAULTS: Record<SectionId, boolean> = { outline: true, backlinks: true, "tags-properties": true, "ai-notes": false };

function loadSections(): Record<SectionId, boolean> {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Record<SectionId, unknown>>) : {};
    const out = { ...DEFAULTS };
    for (const s of SECTIONS) if (typeof v[s.id] === "boolean") out[s.id] = v[s.id] as boolean;
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}
function saveSections(v: Record<SectionId, boolean>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* private mode: the state lasts for this session */
  }
}

const listText = (v: unknown): string => (Array.isArray(v) ? v.filter((x) => typeof x === "string" || typeof x === "number").join(", ") : typeof v === "string" ? v : "");
const listOf = (s: string): string[] => s.split(",").map((x) => x.trim()).filter(Boolean);
const plain = (v: unknown): string => (v instanceof Date ? v.toISOString() : v === undefined || v === null ? "" : String(v));

export function RightPanel({ ws, sb, ig, ai }: { ws: Workspace; sb: Sidebar; ig?: Integrations; ai?: AiController }) {
  const [open, setOpen] = useState(loadSections);
  const tab = ws.active;
  // T10: Distill › Outline and an AI action expand their section (kept per device like a click).
  useEffect(
    () =>
      onExpandSection((id) =>
        setOpen((o) => {
          if (o[id]) return o;
          const next = { ...o, [id]: true };
          saveSections(next);
          return next;
        }),
      ),
    [],
  );
  // T10: with no AI service set up the AI notes section is not drawn; the old shell (a bridge with no `ai`) keeps it (A, ISSUES 72).
  const sections = ai && !ai.showsAiNotes ? SECTIONS.filter((s) => s.id !== "ai-notes") : SECTIONS;
  const toggle = (id: SectionId) => {
    if (!tab) return;
    const next = { ...open, [id]: !open[id] };
    setOpen(next);
    saveSections(next);
  };
  const backlinks = tab?.library && tab.path ? ws.index.backlinks({ library: tab.library, path: tab.path }) : [];
  return (
    <div className="col-body rp">
      {sections.map((s) => {
        const expanded = !!tab && open[s.id];
        return (
          <section key={s.id} className="rp-section">
            <button type="button" className="section" data-testid="section-header" data-section={s.id} aria-expanded={expanded} onClick={() => toggle(s.id)}>
              <span className="section-label" data-testid="section-label">
                {s.label}
                {s.id === "backlinks" && tab && (
                  <>
                    {" · "}
                    <span data-testid="backlinks-count">{backlinks.length}</span>
                  </>
                )}
              </span>
              <span className="rp-caret" aria-hidden="true" />
            </button>
            {expanded && tab && (
              <div className="section-body" data-testid="section-body" data-section={s.id}>
                {s.id === "outline" && <Outline ws={ws} tab={tab} />}
                {s.id === "backlinks" && <Backlinks ws={ws} items={backlinks} />}
                {s.id === "tags-properties" && <TagsProperties ws={ws} sb={sb} tab={tab} />}
                {s.id === "ai-notes" && (ai ? <AiNotesSection ai={ai} tab={tab} /> : <p className="empty-line">No AI notes yet.</p>)}
              </div>
            )}
          </section>
        );
      })}
      {ig && <ClipsSection ws={ws} ig={ig} />}
    </div>
  );
}

function Outline({ ws, tab }: { ws: Workspace; tab: Tab }) {
  const offset = bodyLineOffset(tab.bytes);
  const headings = parseHeadings(tab.text);
  if (!headings.length) return <p className="empty-line">No headings</p>;
  const top = Math.min(...headings.map((h) => h.level));
  return (
    <div className="rp-list outline-list" data-testid="outline-list">
      {headings.map((h, i) => (
        <button
          key={`${h.line}-${i}`}
          type="button"
          className="outline-item"
          data-testid="outline-item"
          data-level={h.level}
          data-line={h.line + offset}
          style={{ marginLeft: `calc(var(--space-3) * ${h.level - top})` }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => ws.goToLine(tab.id, h.line + offset)}
        >
          {h.text}
        </button>
      ))}
    </div>
  );
}

function Backlinks({ ws, items }: { ws: Workspace; items: { library: string; from: string; line: number; lineText: string }[] }) {
  if (!ws.index.ready) return <p className="empty-line">Reading the libraries…</p>;
  if (!items.length)
    return (
      <p className="empty-line" data-testid="backlinks-empty">
        No other note links here
      </p>
    );
  return (
    <div className="rp-list backlinks-list" data-testid="backlinks-list">
      {items.map((b) => (
        <button
          key={`${b.library}:${b.from}:${b.line}`}
          type="button"
          className="backlink-item"
          data-testid="backlink-item"
          data-library={b.library}
          data-path={b.from}
          data-line={b.line}
          title={`${b.from}, line ${b.line}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void ws.open(b.library, b.from, undefined, false, b.line)}
        >
          <span className="backlink-title" data-testid="backlink-title">
            {ws.index.title(b.library, b.from)}
          </span>
          <span className="backlink-line" data-testid="backlink-line">
            {b.lineText.trim()}
          </span>
        </button>
      ))}
    </div>
  );
}

function TagsProperties({ ws, sb, tab }: { ws: Workspace; sb: Sidebar; tab: Tab }) {
  const [raw, setRaw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tags = tab.note ? collectTags(tab.note).map((t) => t.toLowerCase()) : [];
  const fm = tab.note?.frontMatter ?? {};
  const version = `${tab.id}:${tab.rev ?? "new"}`;
  // The raw block is drawn again only when the front matter text itself changed (review r1 should-fix 10): a body change
  // on disk or a save keeps what is being typed.
  const rawText = ws.rawFrontMatter(tab);
  const rawKey = `${tab.id}:${rawText}`;
  /** Fences there, YAML that does not parse: the form is refused (review r1 must-fix 2); only Raw YAML Apply changes it. */
  const broken = frontMatterBroken(tab.bytes);
  /** The note's front matter now (a commit compares with it, not with what the form was drawn from). */
  const current = () => ws.tabs.find((t) => t.id === tab.id)?.note?.frontMatter ?? {};
  const commitList = (key: "tags" | "aliases", value: string) => {
    const now = listText(current()[key]);
    if (listOf(value).join(", ") === listOf(now).join(", ")) return;
    const list = listOf(value);
    void ws.setProperties(tab.id, { [key]: list.length ? list : undefined }).then(setError);
  };
  const commitTitle = (value: string) => {
    const v = value.trim();
    const now = current().title;
    if (v === (typeof now === "string" ? now.trim() : "")) return;
    void ws.setProperties(tab.id, { title: v === "" ? undefined : v }).then(setError);
  };
  const onEnter = (fn: (v: string) => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      fn(e.currentTarget.value);
    }
  };
  return (
    <div className="rp-props">
      <div className="note-tags" data-testid="note-tags">
        {tags.length === 0 ? (
          <span className="empty-line">No tags</span>
        ) : (
          tags.map((t) => (
            <button key={t} type="button" className="note-tag" data-testid="note-tag" data-tag={t} onClick={() => sb.filterTag(t)}>
              #{t}
            </button>
          ))
        )}
      </div>
      <div className="rp-props-head">
        <span className="rp-sub">Properties</span>
        <button
          type="button"
          className="rp-raw-toggle"
          data-testid="prop-raw-toggle"
          aria-pressed={raw}
          onClick={() => {
            setRaw((r) => !r);
            setError(null);
          }}
        >
          {raw ? "Form" : "Raw YAML"}
        </button>
      </div>
      {raw ? (
        <div className="rp-raw" data-testid="raw-yaml" key={rawKey}>
          <textarea className="prop-raw" data-testid="prop-raw" aria-label="Front matter (YAML)" spellCheck={false} defaultValue={rawText} rows={10} />
          {error && (
            <p className="prop-raw-error" data-testid="prop-raw-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="ctl"
            data-testid="prop-raw-apply"
            onClick={(e) => {
              const area = e.currentTarget.parentElement?.querySelector("textarea");
              if (area) void ws.applyRawYaml(tab.id, area.value).then(setError);
            }}
          >
            Apply
          </button>
        </div>
      ) : (
        <form className="properties-form" data-testid="properties-form" key={version} onSubmit={(e) => e.preventDefault()}>
          {broken && (
            <p className="prop-refusal" data-testid="prop-refusal" role="alert">
              {FRONT_MATTER_REFUSAL}
            </p>
          )}
          <label className="prop">
            <span>title</span>
            <input data-testid="prop-title" disabled={broken} defaultValue={typeof fm.title === "string" ? fm.title : ""} onKeyDown={onEnter(commitTitle)} onBlur={(e) => commitTitle(e.currentTarget.value)} />
          </label>
          <label className="prop">
            <span>tags</span>
            <input data-testid="prop-tags" disabled={broken} defaultValue={listText(fm.tags)} onKeyDown={onEnter((v) => commitList("tags", v))} onBlur={(e) => commitList("tags", e.currentTarget.value)} />
          </label>
          <label className="prop">
            <span>aliases</span>
            <input data-testid="prop-aliases" disabled={broken} defaultValue={listText(fm.aliases)} onKeyDown={onEnter((v) => commitList("aliases", v))} onBlur={(e) => commitList("aliases", e.currentTarget.value)} />
          </label>
          <label className="prop">
            <span>ai</span>
            <select
              data-testid="prop-ai"
              disabled={broken}
              defaultValue={fm.ai === "enabled" ? "enabled" : "manual"}
              onChange={(e) => {
                const v = e.currentTarget.value;
                const now = current().ai === "enabled" ? "enabled" : "manual";
                if (v !== now) void ws.setProperties(tab.id, { ai: v }).then(setError);
              }}
            >
              <option value="manual">manual</option>
              <option value="enabled">enabled</option>
            </select>
          </label>
          <div className="prop">
            <span>created</span>
            <span className="prop-ro" data-testid="prop-created">
              {plain(fm.created)}
            </span>
          </div>
          <div className="prop">
            <span>updated</span>
            <span className="prop-ro" data-testid="prop-updated">
              {plain(fm.updated)}
            </span>
          </div>
          {error && error !== FRONT_MATTER_REFUSAL && (
            <p className="prop-raw-error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
