// SPDX-License-Identifier: AGPL-3.0-only
// R2-2: the orange request bar of a request tab (test/R2-2-CONTRACT.md section 4; prototype screen 3 renderReq): the host's
// badge, "Opened from <Host>", what it accepts, the selection line, Cancel and Open in <Host>.
// R2-3 (test/R2-3-CONTRACT.md section 3): a save request's bar instead says "Save from <Host>", holds the Name field,
// "Saving into <folder on screen>", Save here and Cancel, and one reason line while Save here is disabled.
import type { Item } from "../contract";
import { addressTitle } from "../explorer/ui";
import { acceptsText, requestSelectionText } from "./model";
import type { RequestView, SaveView } from "./useRequests";

export function RequestBar({ r, selected }: { r: RequestView; selected: readonly Item[] }) {
  if (r.save) return <SaveBar r={r} s={r.save} />;
  const line = requestSelectionText(
    r.host,
    selected.map((i) => ({ name: i.name, ok: r.accepted(i) !== false })),
  );
  return (
    <div className="req" data-testid="req-bar" data-mode="pick" data-request-id={r.req.requestId} data-host={r.req.hostApp} role="region" aria-label={`Request from ${r.host}`}>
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

function SaveBar({ r, s }: { r: RequestView; s: SaveView }) {
  return (
    <div className="req reqsave" data-testid="req-bar" data-mode="save" data-request-id={r.req.requestId} data-host={r.req.hostApp} role="region" aria-label={`Save from ${r.host}`}>
      <span className="rh" data-host={r.req.hostApp} aria-hidden="true">
        {r.host.charAt(0)}
      </span>
      <b>Save from {r.host}</b>
      <label className="rname">
        <span className="rt">Name</span>
        <input
          type="text"
          data-testid="req-name"
          aria-label="Name"
          value={s.name}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => s.setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            s.submit();
          }}
        />
      </label>
      <span className="rt" data-testid="req-selection">
        {`Saving into ${addressTitle(s.loc)}`}
      </span>
      <span className="g" />
      <button type="button" className="btn sm" data-testid="req-cancel" disabled={r.busy} onClick={r.cancel}>
        Cancel
      </button>
      <button type="button" className="btn sm primary" data-testid="req-save" disabled={!s.canSave} onClick={s.submit}>
        Save here
      </button>
      {s.reason && (
        <span className="rt rreason" data-testid="req-reason">
          {s.reason}
        </span>
      )}
    </div>
  );
}
