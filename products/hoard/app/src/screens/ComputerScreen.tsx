import { useSyncExternalStore } from "react";
import { Icon } from "../components/Icon";
import { asOfTime, chipState, lastSeenText, STATE_LABEL } from "../home/format";
import { homeStore } from "../home/store";

/** S1a Computer detail (H4): status, last seen, direct or relayed, apps with versions, mobile ports (H7). */
export function ComputerScreen({ id, offline, onBack }: { id: string; offline: boolean; onBack: () => void }) {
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
        <p className="home-empty">Mobile ports on this computer show here once Ports is built.</p>
      </div>
    </section>
  );
}
