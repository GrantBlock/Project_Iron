import { useSyncExternalStore } from "react";
import type { MobilePort } from "@hoard/netting-api";
import { Icon } from "../components/Icon";
import { asOfTime, chipState, lastSeenText, STATE_LABEL } from "../home/format";
import { homeStore } from "../home/store";

/** S1a Computer detail (H4): status, last seen, direct or relayed, apps with versions, mobile ports (H7). */
export function ComputerScreen({
  id,
  offline,
  onBack,
  ports = [],
  portsStale = false,
  portNotice = null,
  onOpenPort,
}: {
  id: string;
  offline: boolean;
  onBack: () => void;
  /** H7: this computer's mobile ports (showOnPhones), each opens S4a. */
  ports?: MobilePort[];
  portsStale?: boolean;
  portNotice?: string | null;
  onOpenPort?: (p: MobilePort) => void;
}) {
  const d = useSyncExternalStore(homeStore.subscribe, homeStore.get);
  const node = d.nodes?.find((n) => n.id === id) ?? null;
  const cached = offline || !d.live;
  const state = node ? chipState(node, cached) : "offline";
  return (
    <section className="screen computer" data-testid="screen-computer" aria-labelledby="computer-name">
      <button type="button" className="back-button" data-testid="computer-back" onClick={onBack}>
        <Icon name="back" size={20} strokeWidth={2} />
        <span>Back</span>
      </button>
      <h1 id="computer-name" className="computer__title" data-testid="computer-name">
        {node?.name ?? id}
      </h1>
      {cached && d.nodes !== null ? (
        <p className="computer__asof" data-testid="computer-asof">
          Saved on this phone · as of {asOfTime(d.nodesAsOf)}
        </p>
      ) : null}
      {node ? (
        <>
          <dl className="computer__facts">
            <div className="computer__fact">
              <dt>Status</dt>
              <dd data-testid="computer-status" data-state={state}>
                <span className="computer-dot" data-state={state} aria-hidden="true" /> {STATE_LABEL[state]}
              </dd>
            </div>
            <div className="computer__fact">
              <dt>Last seen</dt>
              <dd data-testid="computer-last-seen">{lastSeenText(node.lastSeen)}</dd>
            </div>
            <div className="computer__fact">
              <dt>Connection</dt>
              <dd data-testid="computer-path">{node.path === "relayed" ? "Relayed (through the relay)" : "Direct"}</dd>
            </div>
          </dl>
          <h2 className="home-section__title home-section__title--rule">Apps</h2>
          <ul className="computer__apps" data-testid="computer-apps">
            {node.apps.map((a) => (
              <li key={a.app} className="computer-app" data-testid={`computer-app-${a.app}`} data-running={a.running ? "true" : "false"}>
                <span className="computer-app__name">{a.app}</span>
                <span className="computer-app__version">{a.version}</span>
                <span className="computer-app__state">{a.running ? "Running" : "Not running"}</span>
              </li>
            ))}
            {node.apps.length === 0 ? <li className="home-empty">No apps reported.</li> : null}
          </ul>
        </>
      ) : (
        <p className="home-empty">{offline
            ? "Nothing saved on this phone for this computer."
            : d.nodes === null
              ? "Loading…"
              : "This computer is not known to Netting."}</p>
      )}
      <h2 className="home-section__title home-section__title--rule">Mobile ports</h2>
      <div className="computer__ports" data-testid="computer-ports">
        {portNotice ? (
          <p className="ports__notice" data-testid="computer-port-notice" role="status">
            {portNotice}
          </p>
        ) : null}
        {ports.length === 0 ? (
          <p className="home-empty">No mobile ports on this computer. Mark a port Show on phones in Shatter.</p>
        ) : (
          <ul className="port-group__list">
            {ports.map((p) => {
              const health = portsStale ? "unknown" : p.status;
              return (
                <li key={p.id}>
                  <button type="button" className="port-row" data-testid="computer-port" data-port-id={p.id} onClick={() => onOpenPort?.(p)}>
                    <span className="port-row__text">
                      <span className="port-row__label">{p.label}</span>
                      <span className="port-row__where">
                        {p.project} · :{p.port}
                      </span>
                    </span>
                    <span className="port-row__status" data-state={health}>
                      <span className="port-health" data-state={health} aria-hidden="true" />
                      {health === "up" ? "Up" : health === "down" ? "Down" : "Unknown"}
                    </span>
                    <span className="port-row__chevron">
                      <Icon name="chevron" size={18} strokeWidth={2} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
