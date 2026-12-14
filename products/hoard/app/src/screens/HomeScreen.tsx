import { ActionCard } from "../components/ActionCard";
import type { Tab } from "../shell/tabs";

/** S1 Home (H1): heading and the three ActionCards. The Computers strip and Recent in Shared come in later tasks. */
export function HomeScreen({ go }: { go: (tab: Tab) => void }) {
  return (
    <section className="screen screen--home" data-testid="screen-home" aria-labelledby="home-heading">
      <h1 id="home-heading" className="home-heading" data-testid="home-heading">
        What are we testing today?
      </h1>
      <div className="action-grid">
        <ActionCard hero eyebrow="Frag" label="Ask Frag about a session" icon="chat" onSelect={() => go("frag")} />
        <ActionCard eyebrow="Jolt" label="Photo to Jolt" icon="camera" onSelect={() => go("jolt")} />
        <ActionCard eyebrow="Ports" label="Open a port" icon="port" onSelect={() => go("ports")} />
      </div>
    </section>
  );
}
