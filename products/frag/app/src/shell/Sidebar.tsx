// The left panel (T1; Collide shell's Sidebar.tsx cut down): the mark and Threads in two groups, Local and Shared
// (START.md D17; empty until threads are stored), then the footer with Appearance and Settings. A complementary
// landmark of its own ("Threads"); the shell removes it when the left panel is hidden.
import { Icon, FragMark } from "../ds";

export interface SidebarProps {
  onAppearance: () => void;
  onSettings: () => void;
}

export function Sidebar({ onAppearance, onSettings }: SidebarProps) {
  return (
    <aside className="side" aria-label="Threads" data-testid="sidebar">
      <div className="sidehead">
        <FragMark size={22} />
        <span className="word">Threads</span>
      </div>
      <div className="scroll">
        <div className="sec">
          <span className="label">Local</span>
        </div>
        <p className="sideempty">No threads on this PC yet.</p>
        <div className="sec">
          <span className="label">Shared</span>
        </div>
        <p className="sideempty">No shared threads yet.</p>
      </div>
      <div className="foot">
        <button type="button" className="btn ghost" onClick={onAppearance}>
          <Icon name="palette" />
          Appearance
        </button>
        <span className="grow" />
        <button type="button" className="btn ghost icon" title="Settings" aria-label="Settings" onClick={onSettings}>
          <Icon name="settings" />
        </button>
      </div>
    </aside>
  );
}
