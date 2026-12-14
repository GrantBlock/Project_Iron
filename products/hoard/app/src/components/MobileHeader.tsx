import { HoardMark } from "./HoardMark";
import { Icon } from "./Icon";
import { StatusDot } from "./StatusDot";
import type { Connection } from "../shell/hook";

/** Mark, HOARD, status dot (always visible), avatar → Settings. */
export function MobileHeader({ connection, onSettings }: { connection: Connection; onSettings: () => void }) {
  return (
    <header className="mobile-header" data-testid="mobile-header">
      <span className="mobile-header__mark">
        <HoardMark width={28} height={28} />
      </span>
      <span className="mobile-header__name">Hoard</span>
      <StatusDot connection={connection} />
      <button type="button" className="avatar-button" data-testid="avatar-button" aria-label="Settings" onClick={onSettings}>
        <Icon name="person" size={20} strokeWidth={1.8} />
      </button>
    </header>
  );
}
