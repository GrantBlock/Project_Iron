// SPDX-License-Identifier: AGPL-3.0-only
// Live preview (T5, like Obsidian's): Markdown marks hide on every line that does not hold the cursor or the selection
// and show on the lines that do. Headings, bold, italic, code, highlights, links, quotes and callouts are styled; tasks
// are real checkboxes; `![[image]]` is an <img>, `![[Note]]` the other note's text, read only.
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Facet, StateEffect, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { isInkEmbed } from "../ink/format";
import { isAudioEmbed } from "../audio/model";

/** What the editor needs from the app for links and embeds (per tab). */
export interface EditorContext {
  /** An image (or other file) embed's object URL, or null when it cannot be read. */
  loadFile(target: string): Promise<{ url: string; image: boolean } | null>;
  /** A note embed's body text, or null when there is no such note. */
  loadNote(target: string): Promise<string | null>;
  /** A click on a `[[link]]` label (the whole target, `#heading` / `#^block` included); `split` with Ctrl (or Cmd). */
  openLink(target: string, split: boolean): void;
  /**
   * T6: where a link's target stands: found, found in no reachable library (drawn as unresolved), or not known yet
   * because the index cannot answer (drawn pending, review r1 must-fix 1).
   */
  linkState?(target: string): LinkState;
  /** T12: an ink embed's preview (the cached SVG), the reason its file cannot be read, or missing; a click on a preview opens the canvas. */
  ink?: {
    preview(target: string): Promise<{ kind: "ok"; url: string } | { kind: "error"; reason: string } | { kind: "missing" }>;
    open(target: string): void;
  };
  /** T16: an audio embed's player (a blob URL) and, when offered, its Transcribe action; null when the file is not there. */
  audio?: {
    player(target: string): Promise<{ url: string; transcribe: (() => void) | null } | null>;
  };
}
export type LinkState = "resolved" | "unresolved" | "pending";
export const editorContext = Facet.define<EditorContext, EditorContext | null>({ combine: (v) => v[0] ?? null });

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
export const isImageTarget = (t: string): boolean => IMAGE.test(t);
/** `Note#Heading` => `Note`; `Note|label` is split by the parser already. */
export const linkTargetName = (t: string): string => t.split("#")[0].trim();

/**
 * False from opening until the user first moves the cursor or edits (A): a note opens fully rendered, its first line
 * included, as the contract's e2e expects; from then on the cursor's lines show their marks.
 */
export const revealed = StateField.define<boolean>({
  create: () => false,
  update: (v, tr) => (tr.effects.some((e) => e.is(unreveal)) ? false : v || tr.docChanged || tr.selection !== undefined),
});
/** T12 (A): the ink canvas closed: the note is drawn fully rendered again, as when it opened, until the cursor moves or the text changes. */
export const unreveal = StateEffect.define<null>();
/** T12: an ink drawing was saved: its embeds load their preview again. */
export const inkSaved = StateEffect.define<null>();
const inkRev = StateField.define<number>({
  create: () => 0,
  update: (v, tr) => (tr.effects.some((e) => e.is(inkSaved)) ? v + 1 : v),
});

/** T6: the link index changed, so the link marks (resolved, unresolved or pending) are drawn again. */
export const indexChanged = StateEffect.define<null>();

/** The line numbers that hold a cursor or a selection (none before `revealed`). */
function activeLines(state: EditorState): Set<number> {
  const out = new Set<number>();
  if (!state.field(revealed, false)) return out;
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number;
    const b = state.doc.lineAt(r.to).number;
    for (let l = a; l <= b; l++) out.add(l);
  }
  return out;
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(o: CheckboxWidget) {
    return o.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-lp-task";
    box.checked = this.checked;
    box.setAttribute("aria-label", this.checked ? "Done task" : "Open task");
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => {
      e.preventDefault();
      toggleTaskAt(view, view.posAtDOM(box));
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

/** Rewrite the one `[ ]` / `[x]` of the task line at `pos`, and nothing else. */
export function toggleTaskAt(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const m = /^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/.exec(line.text);
  if (!m) return false;
  const at = line.from + m[1].length + 1;
  view.dispatch({ changes: { from: at, to: at + 1, insert: m[2] === " " ? "x" : " " } });
  return true;
}

/** Strip a note's Markdown marks for a read-only embed (A: a small renderer; T6 may share one with the preview). */
function renderNote(body: string, into: HTMLElement) {
  const inline = (s: string) =>
    s
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
      .replace(/\[\[([^\]]*)\]\]/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|==|~~|`)(.+?)\1/g, "$2")
      .replace(/(^|\W)[*_](\S.*?\S|\S)[*_](?=\W|$)/g, "$1$2");
  let inFence = false;
  for (const raw of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (raw.trim() === "") continue;
    let text = raw;
    let tag = "p";
    if (!inFence) {
      const h = /^ {0,3}(#{1,6})\s+(.*)$/.exec(text);
      if (h) {
        tag = `h${Math.min(h[1].length + 2, 6)}`;
        text = h[2];
      }
      text = text.replace(/^ {0,3}(> ?)+/, "").replace(/^\[![^\]]+\][+-]?\s*/, "").replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]\s*/, "$1");
      text = inline(text);
    }
    const el = document.createElement(tag);
    el.textContent = text;
    into.appendChild(el);
  }
}

/** T16: the audio embeds on screen, refreshed in place when the transcription state changes. */
const audioEmbeds = new Set<HTMLElement>();
/** T16 review r1 should-fix 5: the recorder stopped; the set lets go of every widget. */
export function clearAudioEmbeds(): void {
  audioEmbeds.clear();
}
export function refreshAudioEmbeds(): void {
  for (const w of [...audioEmbeds]) {
    if (!w.isConnected) {
      audioEmbeds.delete(w);
      continue;
    }
    (w as HTMLElement & { __refresh?: () => void }).__refresh?.();
  }
}

class EmbedWidget extends WidgetType {
  constructor(
    readonly target: string,
    readonly rev = 0,
  ) {
    super();
  }
  eq(o: EmbedWidget) {
    // T16: an audio player is kept as it is (it may be playing); its Transcribe button is refreshed in place (refreshAudioEmbeds).
    if (o.target === this.target && isAudioEmbed(linkTargetName(this.target))) return true;
    return o.target === this.target && o.rev === this.rev;
  }
  toDOM(view: EditorView) {
    const ctx = view.state.facet(editorContext);
    const wrap = document.createElement("div");
    wrap.className = "cm-lp-embed";
    wrap.contentEditable = "false";
    wrap.setAttribute("data-embed", this.target);
    const name = linkTargetName(this.target);
    const isNote = !/\.[A-Za-z0-9]{1,8}$/.test(name) || /\.md$/i.test(name);
    if (!ctx) return wrap;
    if (ctx.audio && isAudioEmbed(name)) {
      const audio = ctx.audio;
      wrap.classList.add("audio-embed");
      let el: HTMLAudioElement | null = null;
      let button: HTMLButtonElement | null = null;
      const draw = () =>
        void audio.player(name).then((p) => {
          if (!p) {
            if (!el) wrap.textContent = `Missing recording ${name}`;
            return;
          }
          if (!el) {
            const box = document.createElement("div");
            box.className = "audio-player";
            box.setAttribute("data-testid", "audio-player");
            el = document.createElement("audio");
            el.controls = true;
            el.preload = "metadata";
            el.src = p.url;
            box.appendChild(el);
            const row = document.createElement("div");
            row.className = "audio-row";
            row.appendChild(box);
            wrap.replaceChildren(row);
          }
          const row = wrap.firstElementChild as HTMLElement;
          if (p.transcribe && !button) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "ctl tap";
            b.setAttribute("data-testid", "audio-transcribe");
            b.textContent = "Transcribe";
            const go = p.transcribe;
            b.addEventListener("mousedown", (e) => e.preventDefault());
            b.addEventListener("click", (e) => {
              e.preventDefault();
              b.disabled = true;
              go();
            });
            row.appendChild(b);
            button = b;
          } else if (!p.transcribe && button) {
            button.remove();
            button = null;
          } else if (p.transcribe && button) button.disabled = false;
        });
      audioEmbeds.add(wrap);
      (wrap as HTMLElement & { __refresh?: () => void }).__refresh = draw;
      draw();
      return wrap;
    }
    if (ctx.ink && isInkEmbed(name)) {
      const ink = ctx.ink;
      wrap.classList.add("ink-embed");
      void ink.preview(name).then((p) => {
        const box = document.createElement("div");
        if (p.kind === "ok") {
          box.setAttribute("data-testid", "ink-preview");
          box.className = "ink-preview";
          box.title = "Open the drawing";
          const img = document.createElement("img");
          img.alt = name.slice(name.lastIndexOf("/") + 1);
          img.src = p.url;
          box.appendChild(img);
          box.addEventListener("mousedown", (e) => e.preventDefault());
          box.addEventListener("click", (e) => {
            e.preventDefault();
            ink.open(name);
          });
        } else if (p.kind === "error") {
          box.setAttribute("data-testid", "ink-error");
          box.className = "ink-error";
          box.textContent = `This drawing cannot be read: ${p.reason}`;
        } else {
          box.setAttribute("data-testid", "ink-missing");
          box.className = "ink-missing";
          box.textContent = `Missing drawing ${name}`;
        }
        wrap.replaceChildren(box);
      });
      return wrap;
    }
    if (isNote) {
      wrap.classList.add("cm-lp-embed-note");
      void ctx.loadNote(name).then((body) => {
        if (body === null) wrap.textContent = `No note "${name}"`;
        else renderNote(body, wrap);
      });
    } else {
      void ctx.loadFile(name).then((f) => {
        if (!f) {
          wrap.textContent = `Missing file ${name}`;
          return;
        }
        if (f.image) {
          const img = document.createElement("img");
          img.alt = name.slice(name.lastIndexOf("/") + 1);
          img.src = f.url;
          wrap.appendChild(img);
        } else {
          wrap.classList.add("cm-lp-embed-file");
          wrap.textContent = name.slice(name.lastIndexOf("/") + 1);
        }
      });
    }
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

// Hidden marks are display:none spans, not replace decorations: CodeMirror draws cursor-buffer <img>s around every
// replaced inline range, and the marks are only ever hidden on lines the cursor is not on. The visible text of a styled
// range gets its own span, so it reads as one element without the marks.
const hideDeco = Decoration.mark({ class: "cm-lp-hide" });
const markOf = (cls: string, attrs?: Record<string, string>) => Decoration.mark({ class: cls, attributes: attrs });
const lineOf = (cls: string) => Decoration.line({ class: cls });

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const active = activeLines(state);
  const out: Range<Decoration>[] = [];
  const lineNo = (pos: number) => doc.lineAt(pos).number;
  const on = (from: number, to: number) => {
    for (let l = lineNo(from), e = lineNo(Math.max(from, to - 1)); l <= e; l++) if (active.has(l)) return true;
    return false;
  };
  const hide = (from: number, to: number) => {
    if (to > from) out.push(hideDeco.range(from, to));
  };
  /** Hide a mark plus the spaces right after it. */
  const hideWithSpace = (from: number, to: number) => {
    let end = to;
    const line = doc.lineAt(from);
    while (end < line.to && doc.sliceString(end, end + 1) === " ") end++;
    hide(from, end);
  };
  const tree = ensureSyntaxTree(state, doc.length, 200) ?? syntaxTree(state);
  tree.iterate({
    enter: (n) => {
      const name = n.name;
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) {
        out.push(lineOf(`cm-lp-h cm-lp-h${heading[1]}`).range(doc.lineAt(n.from).from));
        if (!on(n.from, n.to)) {
          const mark = n.node.getChild("HeaderMark");
          if (mark && mark.from === doc.lineAt(n.from).from + (doc.lineAt(n.from).text.length - doc.lineAt(n.from).text.trimStart().length)) hideWithSpace(mark.from, mark.to);
        }
        const text = /^(\s*#{1,6}\s*)(.*?)\s*$/.exec(doc.lineAt(n.from).text);
        if (text && text[2]) {
          const from = doc.lineAt(n.from).from + text[1].length;
          out.push(markOf("cm-lp-htext").range(from, from + text[2].length));
        }
        return;
      }
      switch (name) {
        case "FencedCode":
        case "CodeBlock": {
          for (let l = lineNo(n.from); l <= lineNo(n.to); l++) out.push(lineOf("cm-lp-codeblock").range(doc.line(l).from));
          return false;
        }
        case "StrongEmphasis":
        case "Emphasis":
        case "InlineCode":
        case "Strikethrough":
        case "Highlight": {
          const cls = { StrongEmphasis: "cm-lp-strong", Emphasis: "cm-lp-em", InlineCode: "cm-lp-code", Strikethrough: "cm-lp-strike", Highlight: "cm-lp-highlight" }[name];
          const markName = { StrongEmphasis: "EmphasisMark", Emphasis: "EmphasisMark", InlineCode: "CodeMark", Strikethrough: "StrikethroughMark", Highlight: "HighlightMark" }[name];
          const marks = n.node.getChildren(markName);
          const open = marks.length >= 2 && marks[0].from === n.from ? marks[0] : null;
          const close = marks.length >= 2 && marks[marks.length - 1].to === n.to ? marks[marks.length - 1] : null;
          if (open && close && close.from > open.to) {
            out.push(markOf(cls).range(open.to, close.from));
            if (!on(n.from, n.to)) {
              hide(open.from, open.to);
              hide(close.from, close.to);
            }
          } else out.push(markOf(cls).range(n.from, n.to));
          return name !== "InlineCode";
        }
        case "WikiLink": {
          const target = n.node.getChild("WikiTarget");
          const label = n.node.getChild("WikiLabel") ?? target;
          if (!target || !label) return false;
          const t = doc.sliceString(target.from, target.to);
          if (on(n.from, n.to)) out.push(markOf("cm-lp-wikilink cm-lp-raw").range(n.from, n.to));
          else {
            hide(n.from, label.from);
            const ctx = state.facet(editorContext);
            const st = ctx?.linkState ? ctx.linkState(t) : "resolved";
            const deco =
              st === "unresolved"
                ? markOf("cm-lp-wikilink cm-lp-unresolved", { "data-wikilink": t, "data-unresolved": "true" })
                : st === "pending"
                  ? markOf("cm-lp-wikilink cm-lp-pending", { "data-wikilink": t, "data-pending": "true" })
                  : markOf("cm-lp-wikilink", { "data-wikilink": t });
            out.push(deco.range(label.from, label.to));
            hide(label.to, n.to);
          }
          return false;
        }
        case "WikiEmbed": {
          const target = n.node.getChild("WikiTarget");
          if (!target) return false;
          // Off the cursor the text hides and the embed shows as a block under its line (embedField): an inline widget
          // would get CodeMirror's cursor-buffer <img>s around it.
          if (on(n.from, n.to)) out.push(markOf("cm-lp-wikilink cm-lp-raw").range(n.from, n.to));
          else hide(n.from, n.to);
          return false;
        }
        case "Link": {
          const url = n.node.getChild("URL");
          const marks = n.node.getChildren("LinkMark");
          if (!url || marks.length < 2 || doc.sliceString(n.from, n.from + 1) !== "[") return false;
          out.push(markOf("cm-lp-link").range(marks[0].to, marks[1].from));
          if (!on(n.from, n.to)) {
            hide(marks[0].from, marks[0].to);
            hide(marks[1].from, n.to);
          }
          return false;
        }
        case "Blockquote": {
          const first = doc.lineAt(n.from);
          const callout = /^(\s*>\s*)(\[![^\]\s]+\][+-]?)(\s*)/.exec(first.text);
          for (let l = first.number; l <= lineNo(n.to); l++) out.push(lineOf(callout ? "cm-lp-callout" : "cm-lp-quote").range(doc.line(l).from));
          if (callout && !active.has(first.number)) hide(first.from + callout[1].length, first.from + callout[0].length);
          return true;
        }
        case "QuoteMark": {
          if (!active.has(lineNo(n.from))) {
            const line = doc.lineAt(n.from);
            const callout = /^(\s*>\s*)(\[![^\]\s]+\][+-]?)/.test(line.text);
            // On a callout's first line the marker hide (above) starts right after "> "; hide only the ">" and one space.
            const end = n.to < line.to && doc.sliceString(n.to, n.to + 1) === " " ? n.to + 1 : n.to;
            if (callout) hide(n.from, Math.min(end, line.from + /^(\s*>\s*)/.exec(line.text)![1].length));
            else {
              hide(n.from, end);
              if (end < line.to) out.push(markOf("cm-lp-qtext").range(end, line.to));
            }
          }
          return false;
        }
        case "Task": {
          const marker = n.node.getChild("TaskMarker");
          const item = n.node.parent;
          const listMark = item?.getChild("ListMark");
          if (!marker || !listMark) return true;
          if (!on(marker.from, marker.to)) {
            const checked = doc.sliceString(marker.from + 1, marker.from + 2).toLowerCase() === "x";
            let end = marker.to;
            if (doc.sliceString(end, end + 1) === " ") end++;
            out.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(listMark.from, end));
            if (checked) out.push(markOf("cm-lp-done").range(end, doc.lineAt(end).to));
          }
          return true;
        }
      }
      return true;
    },
  });
  return Decoration.set(out, true);
}

/** The embeds of the lines off the cursor, as block widgets after their line (block decorations come from a field). */
function buildEmbeds(state: EditorState): DecorationSet {
  const doc = state.doc;
  const active = activeLines(state);
  const out: Range<Decoration>[] = [];
  const tree = ensureSyntaxTree(state, doc.length, 200) ?? syntaxTree(state);
  let side = 1;
  tree.iterate({
    enter: (n) => {
      if (n.name === "FencedCode" || n.name === "CodeBlock") return false;
      if (n.name !== "WikiEmbed") return true;
      const target = n.node.getChild("WikiTarget");
      const line = doc.lineAt(n.from);
      if (target && !active.has(line.number) && !active.has(doc.lineAt(n.to).number))
        out.push(Decoration.widget({ widget: new EmbedWidget(doc.sliceString(target.from, target.to), state.field(inkRev, false) ?? 0), block: true, side: side++ }).range(doc.lineAt(n.to).to));
      return false;
    },
  });
  return Decoration.set(out, true);
}
const embedField = StateField.define<DecorationSet>({
  create: buildEmbeds,
  update(value, tr) {
    if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(inkSaved) || e.is(unreveal)) || syntaxTree(tr.startState) !== syntaxTree(tr.state)) return buildEmbeds(tr.state);
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      const tick = u.transactions.some((tr) => tr.effects.some((e) => e.is(indexChanged) || e.is(unreveal)));
      if (tick || u.docChanged || u.selectionSet || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** Clicks on a rendered link label: open it (Ctrl/Cmd: split). */
const linkClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0) return false;
    const el = (e.target as Element | null)?.closest?.("[data-wikilink]");
    if (!el) return false;
    const ctx = view.state.facet(editorContext);
    if (!ctx) return false;
    e.preventDefault();
    ctx.openLink(el.getAttribute("data-wikilink") ?? "", e.ctrlKey || e.metaKey);
    return true;
  },
});

export const livePreview = [inkRev, embedField, plugin, linkClicks, EditorView.editorAttributes.of({ class: "cm-mode-live" })];
export const sourceView = [EditorView.editorAttributes.of({ class: "cm-mode-source" })];
