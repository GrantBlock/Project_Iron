// T9: the Open port dialog (Collide's Open, replaced) and the New VNC session dialog (D24).
//   Open port: one row per node of the mesh (Self first): its name, online / offline in words, Scan <node> (only on a
//   click, only an online node of a connected mesh, R8) and its ports: the saved ones and the open ones the latest
//   scan found, ascending, each a button `<node>:<port>` that opens it in one click. A typed `<node>:<port>` opens with
//   Open or Enter, or is kept with Save port. Bad input shows its reason (role="alert") and opens nothing.
//   New VNC session: one button per node; one click connects (port: the first of Settings → VNC ports, else 5900).
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ds";
import type { VpnNode } from "../native/bridge";
import { portKind, validateNodePort } from "../native/ports/parse";

export interface ScannedNode {
  node: string;
  ports: number[];
}

/** A node's saved ports: saved under its name (any case) or its address. */
export function savedFor(saved: Record<string, number[]>, n: Pick<VpnNode, "name" | "address">): number[] {
  const keys = new Set([n.name.toLowerCase(), n.address.toLowerCase()]);
  return Object.entries(saved).flatMap(([k, ports]) => (keys.has(k.toLowerCase()) ? ports : []));
}

export interface OpenPortDialogProps {
  /** The mesh's nodes while it is connected (Self first); [] otherwise. */
  nodes: readonly VpnNode[];
  saved: Record<string, number[]>;
  scanned: readonly ScannedNode[];
  scanning: readonly string[];
  vncPorts: readonly number[];
  onScan(node: string): void;
  /** Opens node:port; resolves with the reason when it was refused, else null (the dialog closes). */
  onOpen(node: string, port: number): Promise<string | null>;
  onSavePort(node: string, port: number): void;
  onClose(): void;
}

export function OpenPortDialog(p: OpenPortDialogProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const open = async (node: string, port: number) => {
    setError(await p.onOpen(node, port));
  };
  const typed = () => {
    const r = validateNodePort(text);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    return r;
  };
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <form
        className="dialog card portdialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="op-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") p.onClose();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const r = typed();
          if (r) void open(r.node, r.port);
        }}
      >
        <h3 id="op-title">Open port</h3>
        <label className="field">
          <span className="hint">Node and port, like pc-2:8080 (a node of your tailnet)</span>
          <input ref={input} type="text" aria-label="Node and port" placeholder="node:port" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {error && (
          <span className="hint scerror" role="alert">
            {error}
          </span>
        )}
        <span className="inrow wrap">
          <button type="submit" className="btn primary">
            <Icon name="external-link" />
            Open
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const r = typed();
              if (!r) return;
              setError(null);
              p.onSavePort(r.node, r.port);
            }}
          >
            <Icon name="save" />
            Save port
          </button>
          <button type="button" className="btn" onClick={p.onClose}>
            Close
          </button>
        </span>
        {p.scanning.length > 0 && (
          <span className="hint" role="status">
            Scanning {p.scanning[p.scanning.length - 1]}
          </span>
        )}
        {p.nodes.length === 0 && <p className="sideempty">Connect the mesh VPN to list your tailnet&apos;s nodes.</p>}
        <ul className="portnodes" role="list" aria-label="Port nodes">
          {p.nodes.map((n) => {
            const saved = savedFor(p.saved, n);
            const scan = p.scanned.find((s) => s.node === n.name) ?? null;
            const found = scan?.ports ?? [];
            const ports = [...new Set([...saved, ...found])].sort((a, b) => a - b);
            const busy = p.scanning.includes(n.name);
            return (
              <li key={`${n.name}:${n.address}`} className="portnode">
                <span className={`node${n.online ? " on" : ""}`}>
                  <span className="ndot" aria-hidden="true" />
                  <span className="nname" title={n.address}>
                    {n.name}
                  </span>{" "}
                  {n.self && <span className="badge">this PC</span>} <span className="nmeta">{n.online ? "online" : "offline"}</span>
                  <button type="button" className="btn small" aria-label={`Scan ${n.name}`} disabled={!n.online || busy} onClick={() => p.onScan(n.name)}>
                    <Icon name="scan" size={14} />
                    Scan
                  </button>
                </span>
                {ports.length > 0 && (
                  <div className="portlist" role="list" aria-label={`Ports of ${n.name}`}>
                    {ports.map((port) => (
                      <button key={port} type="button" className="chip mono" data-saved={saved.includes(port) ? "true" : undefined} data-open={found.includes(port) ? "true" : undefined} onClick={() => void open(n.name, port)}>
                        {`${n.name}:${port}`}
                        <span className="portkind" aria-hidden="true">
                          {portKind(port, p.vncPorts) === "vnc" ? " VNC" : " web"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {scan && found.length === 0 && <span className="hint portnone">No open ports</span>}
              </li>
            );
          })}
        </ul>
      </form>
    </div>
  );
}

export interface NewVncDialogProps {
  nodes: readonly VpnNode[];
  port: number;
  onPick(node: string): void;
  onClose(): void;
}

export function NewVncDialog({ nodes, port, onPick, onClose }: NewVncDialogProps) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog card portdialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nv-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <h3 id="nv-title">New VNC session</h3>
        <span className="hint">Pick a node: Shatter connects to its VNC server on port {port}, View only.</span>
        {nodes.length === 0 && <p className="sideempty">Connect the mesh VPN to list your tailnet&apos;s nodes.</p>}
        <ul className="vncnodes" role="list" aria-label="VNC nodes">
          {nodes.map((n, i) => (
            <li key={`${n.name}:${n.address}`}>
              <button ref={i === 0 ? first : undefined} type="button" className={`btn vncnode node${n.online ? " on" : ""}`} disabled={!n.online} aria-label={n.name} onClick={() => onPick(n.name)}>
                <span className="ndot" aria-hidden="true" />
                <span className="nname">{n.name}</span>
                <span className="nmeta" aria-hidden="true">
                  {n.online ? "online" : "offline"}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <span className="inrow wrap">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </span>
      </div>
    </div>
  );
}
