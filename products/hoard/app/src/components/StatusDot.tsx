import type { Connection } from "../shell/hook";

// Labels per SPEC Connection model 4.
export const STATUS_LABEL: Record<Connection, string> = {
  unknown: "Connection not checked yet",
  online: "Online",
  relayed: "Online, relayed",
  "no-tailnet": "Open Tailscale and connect",
  "server-down": "Netting not answering",
  "ca-untrusted": "Netting's certificate is not trusted yet",
  revoked: "This phone was removed from Netting",
};

/** The status dot: gold online, amber relayed, grey or red when Netting cannot be reached. */
export function StatusDot({ connection }: { connection: Connection }) {
  return (
    <span
      className="status-dot"
      data-testid="status-dot"
      data-state={connection}
      role="img"
      aria-label={STATUS_LABEL[connection]}
      title={STATUS_LABEL[connection]}
    />
  );
}
