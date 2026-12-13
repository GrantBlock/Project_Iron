// SPDX-License-Identifier: AGPL-3.0-only
// The header's tab strip (T5, TabBar.dc.html, Collide tab rules): one tab per open note, close, middle-click close,
// the dirty dot, the + button. The Conflict badge slot is T8's.
import type { Workspace } from "./workspace";

export function TabStrip({ ws }: { ws: Workspace }) {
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
