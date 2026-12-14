// SPDX-License-Identifier: AGPL-3.0-only
// The header's tab strip (T5, TabBar.dc.html, Collide tab rules): one tab per open note, close, middle-click close,
// the dirty dot, the + button, T8's Conflict badge.
import type { Workspace } from "./workspace";

/** T8: `onConflict` opens the conflict window again for a tab whose note has an open conflict (its badge). */
export function TabStrip({ ws, onConflict }: { ws: Workspace; onConflict?: (tabId: string) => void }) {
  const { tabs, activeTab } = ws.info();
  return (
    <div className="tabstrip" data-testid="tablist">
      <div className="tabs" role="tablist" aria-label="Open notes">
        {tabs.map((t) => (
          <div
            key={t.id}
            role="tab"
            data-testid="tab"
            tabIndex={t.id === activeTab ? 0 : -1}
            aria-selected={t.id === activeTab}
            className="tab"
            title={t.path ?? t.title}
            onMouseDown={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            onClick={() => ws.activate(t.id)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                void ws.close(t.id);
              }
            }}
          >
            <span className="tab-title">{t.title}</span>
            {t.conflict && (
              <button
                type="button"
                className="tab-conflict"
                data-testid="tab-conflict"
                title="Both PCs changed this note: choose in the conflict window"
                onClick={(e) => {
                  e.stopPropagation();
                  onConflict?.(t.id);
                }}
              >
                Conflict
              </button>
            )}
            {t.dirty && <span className="tab-dirty" data-testid="tab-dirty" aria-label="Unsaved" />}
            <button
              type="button"
              className="tab-close"
              data-testid="tab-close"
              aria-label="Close tab"
              onClick={(e) => {
                e.stopPropagation();
                void ws.close(t.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="ctl icon newtab" aria-label="New tab" title="New tab" onClick={() => ws.requestNewNote()}>
        +
      </button>
    </div>
  );
}
