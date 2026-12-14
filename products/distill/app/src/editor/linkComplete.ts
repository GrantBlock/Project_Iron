// SPDX-License-Identifier: AGPL-3.0-only
// `[[` autocomplete (T6): CodeMirror's completion list over `completeLink` (src/index/suggest.ts) for the note's own
// library (A). Picking an entry puts `insert` and the closing `]]` in place of what was typed, never doubling brackets.
import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { Suggestion } from "../index/suggest";

/** The suggestions for what was typed after `[[` (the app's index of the note's library). */
export type LinkSuggester = (typed: string) => Suggestion[];

function applyLink(insert: string) {
  return (view: EditorView, _c: Completion, from: number, to: number) => {
    const doc = view.state.doc;
    // Brackets the user (or a pair insert) already has after the cursor are reused, not doubled.
    let end = to;
    if (doc.sliceString(end, end + 2) === "]]") end += 2;
    else if (doc.sliceString(end, end + 1) === "]") end += 1;
    const text = insert + "]]";
    view.dispatch({ changes: { from, to: end, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.complete" });
  };
}

export function linkCompletion(suggest: LinkSuggester) {
  const source = (cx: CompletionContext): CompletionResult | null => {
    const m = cx.matchBefore(/\[\[[^[\]\n]*$/);
    if (!m) return null;
    const typed = m.text.slice(2);
    if (typed.includes("|")) return null;
    // `![[` embeds get the same list; a `[[[` is not a link.
    if (m.from > 0 && cx.state.doc.sliceString(m.from - 1, m.from) === "[") return null;
    const options: Completion[] = suggest(typed).map((s, i) => ({ label: s.label, detail: s.detail, type: s.kind, boost: -i, apply: applyLink(s.insert) }));
    if (!options.length) return null;
    return { from: m.from + 2, to: cx.pos, options, filter: false };
  };
  return [
    autocompletion({ override: [source], activateOnTyping: true, interactionDelay: 0, icons: false, defaultKeymap: true }),
  ];
}
