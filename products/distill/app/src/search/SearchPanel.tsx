// SPDX-License-Identifier: AGPL-3.0-only
// T7: the Search panel (Ctrl+Shift+F) in the left sidebar, in place of the library tree: the box, the scope chips of design
// screen 2, the spec's filters (library, folder, tag, updated dates), the count, and the results grouped by note with their
// matching lines and marks. A click opens the note at the line. test/T7-CONTRACT.md "Search panel".
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { Marked } from "./Marked";
import { RENDER_LIMIT, type ScopeChoice, type SearchService } from "./service";

const SCOPES: { scope: ScopeChoice; name: string }[] = [
  { scope: "all", name: "All" },
  { scope: "shared", name: "Shared" },
  { scope: "local", name: "Local" },
];

export function SearchPanel({ search }: { search: SearchService }) {
  useSyncExternalStore(search.subscribe, search.getVersion);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focus = search.focusPanel;
  useLayoutEffect(() => {
    input.current?.focus();
  }, [focus]);
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [search.active]);
  const hits = search.results();
  const asked = search.query.trim() !== "" || search.hasFilter();
  const shown = hits.slice(0, RENDER_LIMIT);
  const active = Math.min(search.active, Math.max(0, shown.length - 1));
  const f = search.form;
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      search.moveActive(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      search.openActive(e.ctrlKey || e.metaKey);
    }
  };
  return (
    <div
      className="search-panel"
      data-testid="search-panel"
      role="search"
      aria-label="Search"
      onKeyDown={(e) => {
        // Escape anywhere in the panel (the box, a chip, a filter) closes it; the tree is back as it was.
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        search.closePanel();
      }}
    >
      <div className="search-top">
        <input
          ref={input}
          className="search-input"
          data-testid="search-input"
          type="text"
          placeholder="Search titles, text, #tags"
          aria-label="Search notes"
          spellCheck={false}
          autoComplete="off"
          value={search.query}
          onChange={(e) => search.setQuery(e.target.value)}
          onKeyDown={onKey}
        />
        <div className="search-chips" role="group" aria-label="Scope">
          {SCOPES.map((s) => (
            <button key={s.scope} type="button" className="scope-chip" data-testid="scope-chip" data-scope={s.scope} aria-pressed={f.scope === s.scope} onClick={() => search.setForm({ scope: s.scope })}>
              {s.name}
            </button>
          ))}
        </div>
        <div className="search-filters">
          <label className="search-field wide">
            <span>Library</span>
            <select data-testid="filter-library" value={f.library} onChange={(e) => search.setForm({ library: e.target.value })}>
              <option value="">Any</option>
              {search.libraryChoices().map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="search-field">
            <span>Folder</span>
            <input data-testid="filter-folder" type="text" placeholder="Projects" spellCheck={false} value={f.folder} onChange={(e) => search.setForm({ folder: e.target.value })} />
          </label>
          <label className="search-field">
            <span>Tag</span>
            <input data-testid="filter-tag" type="text" placeholder="#tag" spellCheck={false} value={f.tag} onChange={(e) => search.setForm({ tag: e.target.value })} />
          </label>
          <label className="search-field">
            <span>Updated from</span>
            <input data-testid="filter-updated-from" type="date" value={f.updatedFrom} onChange={(e) => search.setForm({ updatedFrom: e.target.value })} />
          </label>
          <label className="search-field">
            <span>to</span>
            <input data-testid="filter-updated-to" type="date" value={f.updatedTo} onChange={(e) => search.setForm({ updatedTo: e.target.value })} />
          </label>
        </div>
        <div className="search-meta">
          {asked && (
            <span className="search-count" data-testid="search-count">
              {hits.length} {hits.length === 1 ? "result" : "results"}
            </span>
          )}
          <span className="grow" />
          <button type="button" className="filters-reset" data-testid="filters-reset" onClick={() => search.resetFilters()}>
            Reset filters
          </button>
        </div>
      </div>
      {search.searchNotice && (
        <p className="search-notice" data-testid="search-notice" role="status" title={search.searchNotice}>
          {search.searchNotice}
        </p>
      )}
      <div className="search-results" data-testid="search-results" ref={list} role="list" aria-label="Results">
        {asked && hits.length === 0 && (
          <div className="search-empty" data-testid="search-empty">
            No notes match. Try a #tag or fewer words.
          </div>
        )}
        {shown.map((h, i) => {
          const unreachable = search.unreachable(h.library);
          return (
          <div key={`${h.library}:${h.path}`} className={`result-group${unreachable ? " unreachable" : ""}`} data-testid="result-group" role="listitem" data-library={h.library} data-path={h.path} data-active={i === active ? "true" : "false"} data-unreachable={unreachable ? "true" : undefined}>
            <div className="result-head">
              <button type="button" className="result-title" data-testid="result-title" onClick={() => search.openHit(h)}>
                <Marked text={h.title} ranges={h.titleRanges} />
              </button>
              <span className={`result-badge ${h.scope}`} data-testid="result-badge">
                {h.scope === "shared" ? "SHARED" : "LOCAL"}
              </span>
              {search.offline(h.library) && (
                <span className="flag" data-testid="offline-flag">
                  offline
                </span>
              )}
              {unreachable && (
                <span className="flag" data-testid="unreachable-flag">
                  unreachable
                </span>
              )}
            </div>
            {h.matches.map((m) => (
              <button key={m.line} type="button" className="result-line" data-testid="result-line" data-line={m.line} onClick={() => search.openHit(h, m.line)}>
                <span className="result-snippet" data-testid="result-snippet">
                  <Marked text={m.text} ranges={m.ranges} />
                </span>
              </button>
            ))}
            {h.matchCount > h.matches.length && (
              <span className="result-more" data-testid="result-more">
                +{h.matchCount - h.matches.length} more lines
              </span>
            )}
            <span className="result-path" data-testid="result-path">
              {search.library(h.library)?.name ?? h.library}/{h.path}
            </span>
          </div>
          );
        })}
        {hits.length > RENDER_LIMIT && (
          <div className="search-truncated" data-testid="search-truncated">
            Showing the first {RENDER_LIMIT} of {hits.length} notes. Add a word or a filter to narrow it down.
          </div>
        )}
      </div>
    </div>
  );
}
