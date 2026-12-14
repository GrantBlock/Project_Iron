import { EmptyState } from "../components/EmptyState";

// Empty states for the tabs until their tasks build them (Ports: H7, screens/PortsScreen.tsx).

export function FragScreen() {
  return (
    <section className="screen" data-testid="screen-frag" aria-label="Frag">
      <EmptyState icon="chat" title="Frag">
        Your Frag sessions show here once this phone is paired with Netting.
      </EmptyState>
    </section>
  );
}
