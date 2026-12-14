// SPDX-License-Identifier: AGPL-3.0-only
// The toolbar's edits (T5): each works on the selection or the cursor's line and leaves the cursor in the editor.
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** Wrap each selection in `mark` (or put the cursor between two marks), or unwrap it when it is wrapped already. */
export function wrap(view: EditorView, mark: string): void {
  const { state } = view;
  view.dispatch(
    state.changeByRange((r) => {
      const before = state.sliceDoc(r.from - mark.length, r.from);
      const after = state.sliceDoc(r.to, r.to + mark.length);
      if (!r.empty && before === mark && after === mark)
        return { changes: [{ from: r.from - mark.length, to: r.from }, { from: r.to, to: r.to + mark.length }], range: EditorSelection.range(r.from - mark.length, r.to - mark.length) };
      return { changes: [{ from: r.from, insert: mark }, { from: r.to, insert: mark }], range: EditorSelection.range(r.from + mark.length, r.to + mark.length) };
    }),
  );
}

const LINE_PREFIX = /^(\s*)(#{1,6} |- \[[ xX]\] |[-*+] |\d+[.)] |> )?/;

/** Set the cursor lines' prefix to `prefix` ("# ", "- ", "- [ ] "), or remove it when it is already that prefix. */
export function linePrefix(view: EditorView, prefix: string): void {
  const { state } = view;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l);
  const changes = [...lines].map((n) => {
    const line = state.doc.line(n);
    const m = LINE_PREFIX.exec(line.text)!;
    const from = line.from + m[1].length;
    const to = from + (m[2]?.length ?? 0);
    return { from, to, insert: m[2] === prefix ? "" : prefix };
  });
  const set = state.changes(changes);
  // The cursor goes after an inserted prefix, so typing continues the item.
  view.dispatch({ changes: set, selection: state.selection.map(set, 1), scrollIntoView: true });
}

/** "[[" + "]]" around the selection, or with the cursor between them. */
export function insertLink(view: EditorView): void {
  const { state } = view;
  view.dispatch(
    state.changeByRange((r) => ({
      changes: [{ from: r.from, insert: "[[" }, { from: r.to, insert: "]]" }],
      range: r.empty ? EditorSelection.cursor(r.from + 2) : EditorSelection.range(r.from + 2, r.to + 2),
    })),
  );
}
