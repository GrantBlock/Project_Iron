// SPDX-License-Identifier: AGPL-3.0-only
// R2-2: the orange request bar of a request tab (test/R2-2-CONTRACT.md section 4; prototype screen 3 renderReq): the host's
// badge, "Opened from <Host>", what it accepts, the selection line, Cancel and Open in <Host>.
import type { Item } from "../contract";
import { acceptsText, requestSelectionText } from "./model";
import type { RequestView } from "./useRequests";

export function RequestBar({ r, selected }: { r: RequestView; selected: readonly Item[] }) {
  const line = requestSelectionText(
    r.host,
    selected.map((i) => ({ name: i.name, ok: r.accepted(i) !== false })),
  );
  return (
    <div className="req" data-testid="req-bar" data-request-id={r.req.requestId} data-host={r.req.hostApp} role="region" aria-label={`Request from ${r.host}`}>
      <span className="rh" data-host={r.req.hostApp} aria-hidden="true">
        {r.host.charAt(0)}
      </span>
      <b>Opened from {r.host}</b>
      <span className="rt" data-testid="req-accepts">{`Accepts: ${acceptsText(r.req.accept)} · select one, then Open in ${r.host}`}</span>
      <span className="g" />
      <span className="rt" data-testid="req-selection">
        {line}
      </span>
      <button type="button" className="btn sm" data-testid="req-cancel" disabled={r.busy} onClick={r.cancel}>
        Cancel
      </button>
      <button type="button" className="btn sm primary" data-testid="req-open" disabled={!r.canSend} onClick={r.send}>
        {`Open in ${r.host}`}
      </button>
    </div>
  );
}
