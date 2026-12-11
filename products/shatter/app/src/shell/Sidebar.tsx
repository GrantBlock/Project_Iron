// The left panel (T1; Collide shell's Sidebar.tsx cut down): the mark and Sessions (empty until T2; Nodes come with
// T3, Open port and Saved chats with T9 and T10), then the footer with Appearance and Settings. A complementary
// landmark of its own ("Sessions"); the shell removes it when the left panel is hidden.
import { Icon, ShatterMark } from "../ds";

export interface SidebarProps {
  onAppearance: () => void;
  onSettings: () => void;
}

export function Sidebar({ onAppearance, onSettings }: SidebarProps) {
  return (
    <aside className="side" aria-label="Sessions" data-testid="sidebar">
      <div className="sidehead">
        <ShatterMark size={22} />
        <span className="word">Sessions</span>
      </div>
      <div className="scroll">
        <div className="sec">
          <span className="label">Recent sessions</span>
        </div>
        <p className="sideempty">No sessions yet.</p>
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
