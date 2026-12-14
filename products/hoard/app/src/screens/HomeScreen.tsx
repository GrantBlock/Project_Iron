import { useEffect, useSyncExternalStore } from "react";
import type { Health, NodeStatus } from "@hoard/netting-api";
import { ActionCard } from "../components/ActionCard";
import { asOfTime, chipState, diskSize, extOf, STATE_LABEL, whenText } from "../home/format";
import { homeStore, refreshRecent } from "../home/store";
import type { Tab } from "../shell/tabs";

export type HomeProps = {
  go: (tab: Tab) => void;
  openComputer: (id: string) => void;
  /** H13: the 4th card opens the Distill screen (not a tab). */
  openDistill: () => void;
  /** Netting is not answering, or the browser has no network: draw the cached copy, grey. */
  offline: boolean;
  health: Health | null;
};

/** S1 Home: heading, ActionCards, Computers strip, Netting health line, Recent in Shared (H4). */
export function HomeScreen({ go, openComputer, openDistill, offline, health }: HomeProps) {
  const d = useSyncExternalStore(homeStore.subscribe, homeStore.get);
  // Recent in Shared is re-read every time Home opens.
  useEffect(() => {
    void refreshRecent();
  }, []);
  const cached = offline || !d.live;
  const asOf = asOfTime(d.nodesAsOf);
  return (
    <section className="screen screen--home" data-testid="screen-home" aria-labelledby="home-heading">
      {offline ? (
        <div className="home-offline" data-testid="home-offline-banner" role="status">
          {d.nodesAsOf !== null ? `Offline · as of ${asOf}` : "Offline · nothing saved on this phone yet"}
        </div>
      ) : null}
      <h1 id="home-heading" className="home-heading" data-testid="home-heading">
        What are we testing today?
      </h1>
      <div className="action-grid">
        <ActionCard hero eyebrow="Frag" label="Ask Frag about a session" icon="chat" onSelect={() => go("frag")} />
        <ActionCard eyebrow="Jolt" label="Photo to Jolt" icon="camera" onSelect={() => go("jolt")} />
        <ActionCard eyebrow="Ports" label="Open a port" icon="port" onSelect={() => go("ports")} />
        <ActionCard eyebrow="Distill" label="Notes in Distill" icon="doc" onSelect={openDistill} />
      </div>

      <section className="home-section" aria-labelledby="computers-heading">
        <h2 id="computers-heading" className="home-section__title">
          Computers
        </h2>
        <div className="computers-strip" data-testid="computers-strip">
          {(d.nodes ?? []).map((n) => (
            <ComputerChip key={n.id} node={n} cached={cached} asOf={asOf} onOpen={() => openComputer(n.id)} />
          ))}
          {d.nodes !== null && d.nodes.length === 0 ? <p className="home-empty">No computers yet.</p> : null}
          {d.nodes === null ? <p className="home-empty">{offline ? "Nothing saved on this phone yet." : "Loading…"}</p> : null}
        </div>
      </section>

      <NettingHealth health={health} />

      <section className="home-section" aria-labelledby="recent-heading">
        <h2 id="recent-heading" className="home-section__title home-section__title--rule">
          Recent in Shared
        </h2>
        {d.recent !== null && (offline || !d.recentLive) ? (
          <p className="home-asof" data-testid="recent-asof">
            Saved on this phone · as of {asOfTime(d.recentAsOf)}
          </p>
        ) : null}
        <ul className="recent-list" data-testid="recent-list">
          {(d.recent ?? []).map((f) => (
            <li key={f.id} className="recent-item" data-testid="recent-item">
              <span className="recent-item__ext">{extOf(f.name)}</span>
              <span className="recent-item__name">{f.name}</span>
              <span className="recent-item__when">{whenText(f.modifiedAt)}</span>
            </li>
          ))}
          {d.recent !== null && d.recent.length === 0 ? <li className="home-empty">No files in Shared yet.</li> : null}
        </ul>
      </section>
    </section>
  );
}

function ComputerChip({ node, cached, asOf, onOpen }: { node: NodeStatus; cached: boolean; asOf: string; onOpen: () => void }) {
  const state = chipState(node, cached);
  const status = cached ? `Offline · as of ${asOf}` : STATE_LABEL[state];
  return (
    <button
      type="button"
      className="computer-chip"
      data-testid={`computer-chip-${node.id}`}
      data-state={state}
      {...(cached ? { "data-cached": "true" } : {})}
      onClick={onOpen}
    >
      <span className="computer-chip__name">
        <span className="computer-dot" data-testid="computer-dot" data-state={state} aria-hidden="true" />
        <span className="computer-chip__label">{node.name}</span>
      </span>
      <span className="computer-chip__status">{status}</span>
    </button>
  );
}

function NettingHealth({ health }: { health: Health | null }) {
  return (
    <p className="netting-health" data-testid="netting-health">
      <span className="netting-health__label">Netting</span>
      <span data-testid="health-version">{health ? `v${health.version}` : "version not known yet"}</span>
      <span aria-hidden="true"> · </span>
      <span data-testid="health-disk">{health ? `${diskSize(health.diskFreeBytes)} free` : "disk free not known"}</span>
      <span aria-hidden="true"> · </span>
      <span data-testid="health-relay">{health ? (health.path === "relayed" ? "relayed" : "direct") : "path not known"}</span>
    </p>
  );
}
