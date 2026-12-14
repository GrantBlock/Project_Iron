import type { Connection } from "../shell/hook";

/** "14:05": the time Netting last answered, for "as of [time]". */
export function clockTime(ms: number | null): string {
  const d = new Date(ms ?? Date.now());
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The shell's connection banner (SPEC Connection model 4): relayed, no tailnet or server down; nothing when online. */
export function ConnectionBanner({ connection, lastOkAt }: { connection: Connection; lastOkAt: number | null }) {
  let text: string;
  if (connection === "relayed") text = "Connected, relayed: Netting is reached through the relay, so large files are slower.";
  else if (connection === "no-tailnet") text = "Open Tailscale and connect. Showing what was saved on this phone.";
  else if (connection === "server-down") text = `Netting not answering · as of ${clockTime(lastOkAt)}`;
  else return null;
  return (
    <div className="connection-banner" data-testid="connection-banner" data-state={connection} role="status">
      <span className="connection-banner__dot" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}
