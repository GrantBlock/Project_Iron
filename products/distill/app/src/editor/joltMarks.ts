// SPDX-License-Identifier: AGPL-3.0-only
// The Jolt-link marker (O4, T4 contract "Behaviour" 8): in a Shared note every link to a Local Jolt file
// (`jolt://local/…`) carries data-testid="jolt-link-marker", in live and Source view, so the reader sees it will not
// open on other PCs. The marker's look is minimal (A); T9 may change it.
import { Compartment, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { findJoltLinks } from "../sidebar/joltLinks";

const marker = Decoration.mark({
  class: "cm-jolt-local",
  attributes: { "data-testid": "jolt-link-marker", title: "This links a file on this PC only: it does not open on other PCs" },
});

function build(view: EditorView): DecorationSet {
  const links = findJoltLinks(view.state.doc.toString()).filter((l) => l.scope === "local");
  return Decoration.set(links.map((l) => marker.range(l.from, l.to)));
}

// Outer decorations: the marker wraps the live preview's own marks of the link, so each link is one marked element.
const markers = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) this.decorations = build(u.view);
      }
    },
    { provide: (p) => EditorView.outerDecorations.of((view) => view.plugin(p)?.decorations ?? Decoration.none) },
);

/** Per tab: on for a note of a Shared library, off otherwise. */
export const joltMarkerMode = new Compartment();
export const joltMarkers = (shared: boolean): Extension => (shared ? markers : []);
