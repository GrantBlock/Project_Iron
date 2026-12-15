// SPDX-License-Identifier: AGPL-3.0-only
// T10: Collect actions' scope (A, ISSUES 73: the design draws no dialog): this note (default), a folder of the library, or a tag in use.
// Escape and Cancel close it and nothing is made; Collect makes the new note.
import { useEffect, useRef, useState } from "react";
import type { AiController, CollectDialogState, CollectScope } from "./controller";

export function CollectDialog({ ai, state }: { ai: AiController; state: CollectDialogState }) {
  const [scope, setScope] = useState<CollectScope>("note");
  const [folder, setFolder] = useState("");
  const [tag, setTag] = useState(state.tags[0] ?? "");
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      ai.closeCollect();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ai]);
  const target = scope === "folder" ? folder : scope === "tag" ? tag : "";
  return (
    <div className="dialog collect-dialog" role="dialog" aria-label="Collect actions" data-testid="collect-dialog">
      <strong>Collect actions</strong>
      <p className="hint">Every open task, with a link back to its line, in a new note. Nothing is sent anywhere.</p>
      <label className="collect-field">
        <span>From</span>
        <select ref={first} data-testid="collect-scope" value={scope} onChange={(e) => setScope(e.currentTarget.value as CollectScope)}>
          <option value="note">This note</option>
          <option value="folder">A folder</option>
          <option value="tag">A tag</option>
        </select>
      </label>
      {scope === "folder" && (
        <label className="collect-field">
          <span>Folder</span>
          <select data-testid="collect-target" value={folder} onChange={(e) => setFolder(e.currentTarget.value)}>
            {state.folders.map((f) => (
              <option key={f} value={f}>
                {f === "" ? "(library root)" : f}
              </option>
            ))}
          </select>
        </label>
      )}
      {scope === "tag" && (
        <label className="collect-field">
          <span>Tag</span>
          <select data-testid="collect-target" value={tag} onChange={(e) => setTag(e.currentTarget.value)}>
            {state.tags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="row">
        <button type="button" className="ctl primary" data-testid="collect-run" disabled={scope === "tag" && tag === ""} onClick={() => void ai.runCollect(scope, target)}>
          Collect
        </button>
        <button type="button" className="ctl" data-testid="collect-cancel" onClick={() => ai.closeCollect()}>
          Cancel
        </button>
      </div>
    </div>
  );
}
