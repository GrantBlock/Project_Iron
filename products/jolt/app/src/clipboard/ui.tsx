// SPDX-License-Identifier: AGPL-3.0-only
// T6: the Clipboard column (README "Prototype layout", the prototype's clipHtml(); test/T6-CONTRACT.md section 1): the sync
// switch, the type filters All / Text / Images / Code with the Device and App selects, Pinned (empty until T7) then Recent,
// one card per clip (preview or thumbnail, or the stub's reason; type; PC · app · time), the actions on the selected card,
// and the Clear dialog. A stub shows its reason only and has only Delete.
import type { KeyboardEvent, MouseEvent } from "react";
import type { Clip, SourceApp } from "../contract";
import { Modal } from "../explorer/ui";
import { TYPE_FILTERS, clipKind, type TypeFilter } from "./filters";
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

/** Clear, in the column header. */
export function ClipboardHeaderActions({ c }: { c: Clipboard }) {
  return (
    <button type="button" className="btn sm cclear" data-testid="clip-clear" disabled={c.all.length === 0} onClick={c.askClear}>
      Clear
    </button>
  );
}

export function ClipboardPanel({ c, devices }: { c: Clipboard; devices: string }) {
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
        <select data-testid="clip-device-filter" aria-label="Device" title="Device" value={c.filters.deviceId ?? ""} onChange={(e) => c.setDevice(e.target.value || null)}>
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

      <div className="ph" data-testid="clip-section" data-section="pinned">{`Pinned · ${c.pinned.length}`}</div>
      {c.pinned.length === 0 && <p className="hint cempty">No pinned items.</p>}
      {c.pinned.map((clip) => (
        <ClipRow key={clip.id} c={c} clip={clip} section="pinned" />
      ))}
      <div className="ph" data-testid="clip-section" data-section="recent">{`Recent · ${c.recent.length}`}</div>
      {c.recent.length === 0 && <p className="hint cempty">Nothing recent.</p>}
      {c.recent.map((clip) => (
        <ClipRow key={clip.id} c={c} clip={clip} section="recent" />
      ))}
    </div>
  );
}

function ClipRow({ c, clip, section }: { c: Clipboard; clip: Clip; section: "pinned" | "recent" }) {
  const stub = isStub(clip);
  const selected = c.selected === clip.id;
  const kind = clipKind(clip);
  const image = clip.type === "image" || clip.type === "snip";
  const thumb = !stub && image ? c.thumbs.get(clip.id) : undefined;
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    c.toggleSelect(clip.id);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    c.toggleSelect(clip.id);
  };
  return (
    <div
      className="ci"
      data-testid="clip-row"
      data-clip-id={clip.id}
      data-section={section}
      data-kind={kind}
      data-type={clip.type}
      data-status={stub ? (clip.filter.status === "masked" ? "masked" : "blocked") : "clean"}
      {...(stub ? { "data-reason": clip.filter.reason ?? "" } : {})}
      aria-selected={selected}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={onKey}
    >
      {thumb && <img data-testid="clip-thumb" className="cthumb" src={thumb} alt="" />}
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
        <span data-field="device">{c.deviceName(clip.deviceId)}</span>
        {" · "}
        <span data-field="app">{c.appLabel(clip.sourceApp)}</span>
        <span className="g" />{" "}
        <time data-field="time" dateTime={clip.capturedAt}>
          {relativeTime(clip.capturedAt, c.now)}
        </time>
      </span>
      {selected && (
        <span className="cia">
          {!stub && (
            <>
              <button type="button" className="btn sm primary" data-testid="clip-action-copy" disabled={clip.type === "file"} onClick={() => void c.copy(clip)}>
                Copy
              </button>
              <button type="button" className="btn sm" data-testid="clip-action-pin" disabled title="Pin comes with the next update">
                Pin
              </button>
              <button
                type="button"
                className="btn sm"
                data-testid="clip-action-save"
                disabled={c.offline || !canSaveToShared(clip)}
                title={c.offline ? "Netting is offline" : undefined}
                onClick={() => void c.save(clip)}
              >
                Save to Shared
              </button>
            </>
          )}
          <button type="button" className="btn sm" data-testid="clip-action-delete" onClick={() => void c.remove(clip)}>
            Delete
          </button>
        </span>
      )}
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
