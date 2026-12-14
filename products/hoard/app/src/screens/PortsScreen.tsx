// S4 Ports (H7; design/screens/Ports.dc.html): the mobile ports marked "Show on phones" in Shatter, grouped by
// project, each with its computer and a health dot. Tap opens S4a. There is no way to create a port here: Shatter
// creates them (SPEC "Mobile ports", stated).
import type { MobilePort } from "@hoard/netting-api";
import { clockTime } from "../components/ConnectionBanner";
import { Icon } from "../components/Icon";
import { groupPorts } from "../ports/store";

const STATUS_TEXT: Record<MobilePort["status"], string> = { up: "Up", down: "Down", unknown: "Unknown" };

export type PortsNotice = null | "offline" | "open-failed" | "unsafe-url";

export function PortsScreen({
  ports,
  nodeNames,
  loaded,
  stale,
  asOf,
  notice,
  onOpen,
}: {
  ports: MobilePort[];
  nodeNames: Record<string, string>;
  loaded: boolean;
  /** The list came from the cache (Netting did not answer): health is not current, so dots show unknown. */
  stale: boolean;
  asOf: number | null;
  notice: PortsNotice;
  onOpen: (port: MobilePort) => void;
}) {
  const groups = groupPorts(ports);
  return (
    <section className="screen ports" data-testid="screen-ports" aria-labelledby="ports-heading">
      <div className="ports__intro">
        <h1 className="ports__title" id="ports-heading">
          Mobile ports
        </h1>
        <p className="ports__lede">Ports marked Show on phones in Shatter. They open through Netting, never straight to a computer.</p>
      </div>
      {notice === "offline" ? (
        <p className="ports__notice" data-testid="port-offline-notice" role="status">
          You're offline. Connect to Netting to open a port.
        </p>
      ) : notice === "open-failed" ? (
        <p className="ports__notice" data-testid="port-open-error" role="status">
          Netting couldn't open that port. Try again.
        </p>
      ) : notice === "unsafe-url" ? (
        <p className="ports__notice" data-testid="port-open-error" data-reason="unsafe-url" role="alert">
          Netting answered with an address that isn't this port's own, so Hoard won't open it.
        </p>
      ) : null}
      {stale ? (
        <p className="ports__asof" data-testid="ports-asof">
          Saved list · as of {clockTime(asOf)}. Health is shown when Netting answers.
        </p>
      ) : null}
      {groups.map((g) => (
        <section className="port-group" data-testid="port-group" data-project={g.project} key={g.project}>
          <h2 className="port-group__title" data-testid="port-group-title">
            {g.project}
          </h2>
          <ul className="port-group__list">
            {g.ports.map((p) => {
              const health = stale ? "unknown" : p.status;
              return (
              <li key={p.id}>
                <button type="button" className="port-row" data-testid="port-row" data-port-id={p.id} onClick={() => onOpen(p)}>
                  <span className="port-row__text">
                    <span className="port-row__label">{p.label}</span>
                    <span className="port-row__where" data-testid="port-computer">
                      {nodeNames[p.nodeId] ?? p.nodeId} · :{p.port}
                    </span>
                  </span>
                  <span className="port-row__status" data-state={health}>
                    <span className="port-health" data-testid="port-health" data-state={health} aria-hidden="true" />
                    {STATUS_TEXT[health]}
                  </span>
                  <span className="port-row__chevron">
                    <Icon name="chevron" size={18} strokeWidth={2} />
                  </span>
                </button>
              </li>
              );
            })}
          </ul>
        </section>
      ))}
      {loaded && groups.length === 0 ? (
        <p className="ports__empty" data-testid="ports-empty">
          No ports are shown on phones yet. Mark a port Show on phones in Shatter and it appears here.
        </p>
      ) : null}
    </section>
  );
}
