import { EmptyState } from "../components/EmptyState";

// Empty states for the tabs until their tasks build them.

export function JoltScreen() {
  return (
    <section className="screen" data-testid="screen-jolt" aria-label="Jolt">
      <EmptyState icon="folder" title="Jolt">
        Shared files and the clipboard show here once this phone is paired with Netting.
      </EmptyState>
    </section>
  );
}

export function FragScreen() {
  return (
    <section className="screen" data-testid="screen-frag" aria-label="Frag">
      <EmptyState icon="chat" title="Frag">
        Your Frag sessions show here once this phone is paired with Netting.
      </EmptyState>
    </section>
  );
}

export function PortsScreen() {
  return (
    <section className="screen" data-testid="screen-ports" aria-label="Ports">
      <EmptyState icon="port" title="Ports">
        Mobile ports from your computers show here once this phone is paired with Netting.
      </EmptyState>
    </section>
  );
}
