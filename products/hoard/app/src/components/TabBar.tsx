import { Icon } from "./Icon";
import { TABS, TAB_INFO, type Tab } from "../shell/tabs";

/** Four equal tabs. The active one carries aria-current="page". */
export function TabBar({ active, onSelect }: { active: Tab | null; onSelect: (tab: Tab) => void }) {
  return (
    <nav className="tab-bar" data-testid="tab-bar" aria-label="Main">
      {TABS.map((t) => (
        <button
          key={t}
          type="button"
          className="tab-bar__tab"
          data-testid={`tab-${t}`}
          aria-current={t === active ? "page" : undefined}
          onClick={() => onSelect(t)}
        >
          <Icon name={TAB_INFO[t].icon} />
          <span className="tab-bar__label">{TAB_INFO[t].label}</span>
        </button>
      ))}
    </nav>
  );
}
