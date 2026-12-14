// SPDX-License-Identifier: AGPL-3.0-only
// T7: Quick open (Ctrl+K), the palette of design screen 2 (Search.dc.html): a 720 px box over the viewing area with the input
// row (box, count, Esc), the rows (title, badge, place), Create note, and the key hints. test/T7-CONTRACT.md "Quick open".
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { Marked } from "./Marked";
import type { SearchService } from "./service";

export function QuickOpen({ search }: { search: SearchService }) {
  useSyncExternalStore(search.subscribe, search.getVersion);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = search.paletteOpen;
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  });
  if (!open) return null;
  const { hits, create } = search.quick();
  const rows = hits.length + (create ? 1 : 0);
  const selected = Math.min(search.selected, Math.max(0, rows - 1));
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      search.closePalette();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      search.moveSelected(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (rows) search.chooseQuick(selected, e.ctrlKey || e.metaKey);
    }
  };
  return (
    <>
      <div className="quick-scrim" data-testid="quick-scrim" onMouseDown={() => search.closePalette()} />
      <div className="quick-palette" data-testid="quick-palette" role="dialog" aria-label="Quick open">
        <div className="quick-inputrow" data-testid="quick-inputrow">
          <input
            ref={input}
            className="quick-input"
            data-testid="quick-input"
            type="text"
            placeholder="Open a note by title, alias or path"
            aria-label="Quick open"
            aria-controls="quick-list"
            spellCheck={false}
            autoComplete="off"
            value={search.quickQuery}
            onChange={(e) => search.setQuickQuery(e.target.value)}
            onKeyDown={onKey}
          />
          <span className="quick-count" data-testid="quick-count">
            {hits.length} {hits.length === 1 ? "result" : "results"}
          </span>
          <kbd className="quick-esc" data-testid="quick-esc">
            Esc
          </kbd>
        </div>
        {search.quickNotice && (
          <p className="quick-notice" data-testid="quick-notice" role="status">
            {search.quickNotice}
          </p>
        )}
        <div className="quick-list" data-testid="quick-list" id="quick-list" role="listbox" aria-label="Notes" ref={list}>
          {hits.map((h, i) => {
            const lib = search.library(h.library);
            const unreachable = search.unreachable(h.library);
            return (
              <div
                key={`${h.library}:${h.path}`}
                className="quick-row"
                data-testid="quick-row"
                role="option"
                aria-selected={i === selected}
                data-library={h.library}
                data-path={h.path}
                data-via={h.via}
                data-recent={h.recent ? "true" : "false"}
                data-unreachable={unreachable ? "true" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => search.chooseQuick(i, e.ctrlKey || e.metaKey)}
              >
                <span className="quick-row-head">
                  <span className="result-title" data-testid="result-title">
                    {h.via === "title" ? <Marked text={h.title} ranges={h.ranges} /> : h.title}
                  </span>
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
                </span>
                {h.via === "alias" && (
                  <span className="quick-matched" data-testid="quick-matched">
                    alias <Marked text={h.matched} ranges={h.ranges} />
                  </span>
                )}
                <span className="result-path" data-testid="result-path">
                  {lib?.name ?? h.library}/{h.path}
                </span>
              </div>
            );
          })}
          {create && (
            <div className="quick-row quick-create" data-testid="quick-create" role="option" aria-selected={selected === hits.length} onMouseDown={(e) => e.preventDefault()} onClick={() => search.chooseQuick(hits.length, false)}>
              <span className="quick-row-head">
                <span className="quick-create-plus" aria-hidden="true">
                  +
                </span>
                <span>
                  Create note “<b>{create}</b>”
                </span>
              </span>
            </div>
          )}
        </div>
        <div className="quick-footer" data-testid="quick-footer">
          <span>↑↓ move</span>
          <span>Enter open</span>
          <span>Ctrl+Enter open in a new tab</span>
          <span>Esc close</span>
        </div>
      </div>
    </>
  );
}
