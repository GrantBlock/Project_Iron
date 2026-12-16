// SPDX-License-Identifier: AGPL-3.0-only
// T6: the Clipboard column (README "Prototype layout", the prototype's clipHtml(); test/T6-CONTRACT.md section 1): the sync
// switch, the type filters All / Text / Images / Code with the PC and App selects, Pinned (empty until T7) then This PC,
// one card per clip (preview or thumbnail, or the stub's reason; type; PC · app · time), the actions on the selected card,
// and the Clear dialog. A stub shows its reason only and has only Delete.
// T7 (test/T7-CONTRACT.md section 1): Pinned rows (the pin marker, the label, Copy / Unpin / Save to Shared), the optional
// label field and Pin on a selected clean Recent row, and Other PCs (metadata only until Pull, then the text and Copy).
// Pinned and peer rows are greyed with their last-known data while Netting (or their PC) is offline (J2).
// R2-5 (test/R2-5-CONTRACT.md): v2's sections "Pinned · on Netting · N", "This PC · N" (Clear in its header row; data-section
// stays `recent`) and "Other PCs · N", " · offline" on the first and last while Netting is unreachable, v2's empty texts, the
// "Filter by PC" select, a striped band on a stub, and the footer note with the Agent's limits (limits.ts).
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Clip, PinnedClip, SourceApp } from "../contract";
import { Icon } from "../ds";
import { Modal } from "../explorer/ui";
import { TYPE_FILTERS, clipKind, type TypeFilter } from "./filters";
import { DEFAULT_FOOT_LIMITS, footnoteText, type FootLimits } from "./limits";
import { LABEL_MAX, PREVIEW_MAX } from "./pins";
import { canSaveToShared } from "./saveName";
import { isStub, stubText } from "./stub";
import { relativeTime } from "./time";
import type { Clipboard } from "./useClipboard";

const FILTER_NAMES: Record<TypeFilter, string> = { all: "All", text: "Text", images: "Images", code: "Code" };
const TYPE_NAMES: Record<Clip["type"], string> = { text: "Text", markdown: "Markdown", image: "Image", file: "File", snip: "Snip" };

/** The type label of a row: the clip's type, with Code for text detected as code. */
export function clipTypeLabel(clip: Clip): string {
  return clipKind(clip) === "code" ? "Code" : TYPE_NAMES[clip.type] ?? "Text";
}

/** R2-2: Open in <Host> for a clip while a request tab is in front (null: not offered for that clip). */
export interface ClipOpenIn {
  host: string;
  action(clip: Clip): (() => void) | null;
}

export function ClipboardPanel({ c, devices, openIn, limits = DEFAULT_FOOT_LIMITS }: { c: Clipboard; devices: string; openIn?: ClipOpenIn | null; limits?: FootLimits }) {
  const off = c.offline ? " · offline" : "";
  return (
    <div className="clips">
      <div className="csync">
        <button type="button" className="csw" data-testid="clip-sync" aria-pressed={c.sync} aria-label="Sync clipboard across devices" title="Sync clipboard across devices" onClick={c.toggleSync} />
        <span>Clipboard sync across {devices}</span>
      </div>
      <div className="clipf" data-testid="clip-filters" role="group" aria-label="Clip type">
        {TYPE_FILTERS.map((t) => (
          <button key={t} type="button" aria-pressed={c.filters.type === t} onClick={() => c.setType(t)}>
            {FILTER_NAMES[t]}
          </button>
        ))}
      </div>
      <div className="cselects">
        <select data-testid="clip-device-filter" aria-label="Filter by PC" title="Filter by PC" value={c.filters.deviceId ?? ""} onChange={(e) => c.setDevice(e.target.value || null)}>
          <option value="">All PCs</option>
          {c.deviceOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
        <select data-testid="clip-app-filter" aria-label="App" title="App" value={c.filters.app ?? ""} onChange={(e) => c.setApp((e.target.value || null) as SourceApp | null)}>
          <option value="">All apps</option>
          {c.appOptions.map((a) => (
            <option key={a.app} value={a.app}>
              {a.label}
            </option>
          ))}
        </select>
      </div>

      <div className="ph">
        <span data-testid="clip-section" data-section="pinned">{`Pinned · on Netting · ${c.pinned.length}${off}`}</span>
      </div>
      {c.pinned.length === 0 && <p className="hint cempty">No pinned clips.</p>}
      {c.pinned.map((p) => (
        <ClipRow key={p.id} c={c} clip={c.pinClip(p)} pin={p} section="pinned" />
      ))}
      {/* R2-5: This PC's clips are always live (no offline suffix); Clear sits in its header row and clears only them. */}
      <div className="ph phx">
        <span data-testid="clip-section" data-section="recent">{`This PC · ${c.recent.length}`}</span>
        <button type="button" className="btn sm ghost cclear" data-testid="clip-clear" disabled={c.all.length === 0} onClick={c.askClear}>
          Clear
        </button>
      </div>
      {c.recent.length === 0 && <p className="hint cempty">Nothing copied on this PC.</p>}
      {c.recent.map((clip) => (
        <ClipRow key={clip.id} c={c} clip={clip} section="recent" openIn={openIn} />
      ))}
      <div className="ph">
        <span data-testid="clip-section" data-section="peers">{`Other PCs · ${c.peers.length}${off}`}</span>
      </div>
      {c.peers.length === 0 && <p className="hint cempty">Nothing from other PCs.</p>}
      {c.peers.map((clip) => (
        <PeerRow key={`${clip.deviceId}/${clip.id}`} c={c} clip={clip} />
      ))}
      <p className="hint cfoot" data-testid="clip-footnote">
        {footnoteText(limits)}
      </p>
    </div>
  );
}

function Meta({ c, clip, testId }: { c: Clipboard; clip: Clip; testId: string }) {
  return (
    <span className="meta" data-testid={testId}>
      <span data-field="device">{c.deviceName(clip.deviceId)}</span>
      {" · "}
      <span data-field="app">{c.appLabel(clip.sourceApp)}</span>
      <span className="g" />{" "}
      <time data-field="time" dateTime={clip.capturedAt}>
        {relativeTime(clip.capturedAt, c.now)}
      </time>
    </span>
  );
}

function ClipRow({ c, clip, section, pin, openIn }: { c: Clipboard; clip: Clip; section: "pinned" | "recent"; pin?: PinnedClip; openIn?: ClipOpenIn | null }) {
  const stub = isStub(clip);
  // R2-2: a clean clip of a type the request takes, and only from This PC's history (A: not a pinned row).
  const sendClip = !stub && !pin && openIn ? openIn.action(clip) : null;
  const selected = c.isSelected(clip.id, section);
  const kind = clipKind(clip);
  const image = clip.type === "image" || clip.type === "snip";
  const thumb = !stub && image ? (pin ? c.pinThumbs.get(pin.id) : c.thumbs.get(clip.id)) : undefined;
  const greyed = !!pin && c.offline;
  const [label, setLabel] = useState("");
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, input")) return;
    c.toggleSelect(clip.id, section);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    c.toggleSelect(clip.id, section);
  };
  return (
    <div
      className="ci"
      data-testid="clip-row"
      data-clip-id={clip.id}
      data-section={section}
      {...(pin ? { "data-pin-id": pin.id } : {})}
      data-offline={greyed ? "true" : "false"}
      data-kind={kind}
      data-type={clip.type}
      data-status={stub ? (clip.filter.status === "masked" ? "masked" : "blocked") : "clean"}
      {...(stub ? { "data-reason": clip.filter.reason ?? "" } : {})}
      aria-selected={selected}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={onKey}
    >
      {stub && <span className="cstripe" data-testid="clip-stub-stripe" aria-hidden="true" />}
      {thumb && <img data-testid="clip-thumb" className="cthumb" src={thumb} alt="" />}
      {pin?.label !== undefined && (
        <span className="clabel" data-testid="clip-label">
          {pin.label}
        </span>
      )}
      <div className="ctop">
        {stub ? (
          <span className="tx stub" data-testid="clip-stub">
            {stubText(clip.filter)}
          </span>
        ) : image ? (
          <span className="grow" />
        ) : (
          <span className={`tx${kind === "code" ? " code" : ""}`} data-testid="clip-text">
            {clip.preview}
          </span>
        )}
        <span className="ctype" data-testid="clip-type">
          {clipTypeLabel(clip)}
        </span>
      </div>
      <span className="meta" data-testid="clip-meta">
        {pin && <Icon name="pin" size={12} className="cpin" data-testid="clip-pin-marker" />}
        <span data-field="device">{c.deviceName(clip.deviceId)}</span>
        {" · "}
        <span data-field="app">{c.appLabel(clip.sourceApp)}</span>
        <span className="g" />{" "}
        <time data-field="time" dateTime={clip.capturedAt}>
          {relativeTime(clip.capturedAt, c.now)}
        </time>
      </span>
      {selected && !stub && !pin && (
        <input
          type="text"
          className="cpinlabel"
          data-testid="clip-pin-label"
          aria-label="Pin label (optional)"
          placeholder="Pin label (optional)"
          maxLength={LABEL_MAX}
          value={label}
          disabled={!c.connected}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && c.canPin(clip)) void c.pin(clip, label);
          }}
        />
      )}
      {selected && (
        <span className="cia">
          {!stub && (
            <>
              {sendClip && openIn && (
                <button type="button" className="btn sm primary" data-testid="clip-action-open-in-host" onClick={sendClip}>
                  {`Open in ${openIn.host}`}
                </button>
              )}
              <button
                type="button"
                className="btn sm primary"
                data-testid="clip-action-copy"
                disabled={clip.type === "file"}
                onClick={() => void (pin ? c.copyPinned(pin) : c.copy(clip))}
              >
                Copy
              </button>
              {pin ? (
                <button type="button" className="btn sm" data-testid="clip-action-pin" disabled={!c.connected} title={c.connected ? undefined : "Netting is offline"} onClick={() => void c.unpin(pin)}>
                  Unpin
                </button>
              ) : (
                <button
                  type="button"
                  className="btn sm"
                  data-testid="clip-action-pin"
                  disabled={!c.canPin(clip)}
                  title={c.connected ? undefined : "Netting is offline"}
                  onClick={() => void c.pin(clip, label)}
                >
                  Pin
                </button>
              )}
              <button
                type="button"
                className="btn sm"
                data-testid="clip-action-save"
                disabled={c.offline || !canSaveToShared(clip)}
                title={c.offline ? "Netting is offline" : undefined}
                onClick={() => void (pin ? c.savePinned(pin) : c.save(clip))}
              >
                Save to Shared
              </button>
            </>
          )}
          {!pin && (
            <button type="button" className="btn sm" data-testid="clip-action-delete" onClick={() => void c.remove(clip)}>
              Delete
            </button>
          )}
        </span>
      )}
    </div>
  );
}

/** Another PC's clip: its PC, app, type and time; the content only after Pull (SPEC screen 3 "Pull from <PC>"). */
function PeerRow({ c, clip }: { c: Clipboard; clip: Clip }) {
  const got = c.pulled.get(clip.id);
  const offline = c.peerOffline(clip.deviceId);
  const pullable = clip.type === "text" || clip.type === "markdown";
  return (
    <div className="ci peer" data-testid="peer-row" data-clip-id={clip.id} data-device-id={clip.deviceId} data-pulled={got ? "true" : "false"} data-offline={offline ? "true" : "false"}>
      <div className="ctop">
        {got ? (
          <span className="tx" data-testid="peer-text">
            {(got.content ?? "").slice(0, PREVIEW_MAX)}
          </span>
        ) : (
          <span className="grow" />
        )}
        <span className="ctype" data-testid="peer-type">
          {TYPE_NAMES[clip.type] ?? "Text"}
        </span>
      </div>
      <Meta c={c} clip={clip} testId="peer-meta" />
      <span className="cia">
        {got ? (
          <button type="button" className="btn sm primary" onClick={() => void c.copyPulled(clip.id)}>
            Copy
          </button>
        ) : (
          pullable && (
            <button
              type="button"
              className="btn sm"
              data-testid="peer-pull"
              disabled={offline || !c.connected}
              title={offline ? "This PC or Netting is offline" : undefined}
              onClick={() => void c.pull(clip)}
            >
              {`Pull from ${c.deviceName(clip.deviceId)}`}
            </button>
          )
        )}
      </span>
    </div>
  );
}

export function ClearDialog({ c }: { c: Clipboard }) {
  return (
    <Modal label="Clear clipboard history" onCancel={c.cancelClear}>
      <b className="mtitle">Clear clipboard history</b>
      <span>This removes this PC's clipboard history from the Netting Agent. It cannot be undone.</span>
      <div className="mfoot">
        <button type="button" className="btn" onClick={c.cancelClear}>
          Cancel
        </button>
        <button type="button" className="btn primary" onClick={() => void c.clearAll()}>
          Clear all
        </button>
      </div>
    </Modal>
  );
}
