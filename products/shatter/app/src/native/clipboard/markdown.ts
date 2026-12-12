// T5: the two pure helpers of clipboard capture (D29, success criterion 2): a small HTML → Markdown converter (A: no
// new dependency) and the origin tag from the foreground app. No Node or Electron imports.

export type CaptureOrigin = "claude-app" | "chatgpt-app" | "claude-code" | "other-app";

/** The foreground window: its process name ("Claude.exe") and its title. */
export interface ForegroundApp {
  name: string;
  title: string;
}

/** Terminals whose title names Claude count as Claude Code (A). */
const TERMINALS = new Set(["windowsterminal", "wt", "cmd", "powershell", "pwsh", "conhost", "openconsole"]);

/** D29: which app a copy came from. */
export function originFor(app: ForegroundApp | null): CaptureOrigin {
  if (!app) return "other-app";
  const name = String(app.name ?? "")
    .replace(/\.exe$/i, "")
    .toLowerCase();
  if (name === "claude") return "claude-app";
  if (name === "chatgpt") return "chatgpt-app";
  if (TERMINALS.has(name) && String(app.title ?? "").toLowerCase().includes("claude")) return "claude-code";
  return "other-app";
}

// ---- HTML → Markdown -------------------------------------------------------------------------------------------

interface El {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
}
type Node = El | string;

const VOID = new Set(["br", "hr", "img", "meta", "link", "input", "wbr", "col", "area", "base", "source"]);
const DROP = new Set(["style", "script", "head", "title", "template", "noscript"]);
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer", "main", "aside", "nav", "figure", "figcaption", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "dl", "dt", "dd", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "pre", "blockquote", "hr", "body", "html"]);
/** Tags that close an open one of the same kind (HTML's implied end tags, enough for copied replies). */
const SELF_CLOSING_SIBLING = new Set(["li", "p", "tr", "td", "th", "dt", "dd"]);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", times: "×", deg: "°" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

function parse(html: string): El {
  const root: El = { tag: "#root", attrs: {}, children: [] };
  const stack: El[] = [root];
  const top = () => stack[stack.length - 1];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+|<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      top().children.push(m[4]);
      continue;
    }
    if (m[2] === undefined) continue; // comment, doctype, processing instruction
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    if (DROP.has(tag)) {
      // Skip everything up to the matching end tag.
      const end = html.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
      re.lastIndex = end < 0 ? html.length : html.indexOf(">", end) + 1 || html.length;
      continue;
    }
    if (SELF_CLOSING_SIBLING.has(tag) && top().tag === tag) stack.pop();
    const el: El = { tag, attrs: parseAttrs(m[3] ?? ""), children: [] };
    top().children.push(el);
    if (!VOID.has(tag) && !/\/\s*$/.test(m[3] ?? "")) stack.push(el);
  }
  return root;
}

/** The text of a node as it is (for code), entities decoded. */
const rawText = (n: Node): string => (typeof n === "string" ? decodeEntities(n) : n.tag === "br" ? "\n" : n.children.map(rawText).join(""));

const collapse = (s: string) => s.replace(/[ \t\r\n\f]+/g, " ");

/** Wrap inline content with a marker, keeping the spaces at its edges outside. */
function wrap(inner: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : inner;
}

function inline(n: Node): string {
  if (typeof n === "string") return collapse(decodeEntities(n));
  const inner = () => n.children.map(inline).join("");
  switch (n.tag) {
    case "br":
      return "\n";
    case "strong":
    case "b":
      return wrap(inner(), "**");
    case "em":
    case "i":
      return wrap(inner(), "*");
    case "code": {
      const t = rawText(n).replace(/\n/g, " ");
      return t ? (t.includes("`") ? `\`\` ${t} \`\`` : `\`${t}\``) : "";
    }
    case "a": {
      const text = inner().trim();
      const href = n.attrs.href ?? "";
      return href && text ? `[${text}](${href})` : text;
    }
    case "img":
      return n.attrs.alt ?? "";
    default:
      return inner();
  }
}

/** Inline text as a block: line breaks kept, each line trimmed. */
const tidy = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/^\n+|\n+$/g, "");

function blocks(nodes: Node[]): string[] {
  const out: string[] = [];
  let buf = "";
  const flush = () => {
    const t = tidy(buf);
    if (t) out.push(t);
    buf = "";
  };
  for (const n of nodes) {
    if (typeof n === "string" || !BLOCK.has(n.tag)) {
      buf += inline(n);
      continue;
    }
    flush();
    out.push(...block(n));
  }
  flush();
  return out;
}

const indent = (s: string, by: string) =>
  s
    .split("\n")
    .map((l, i) => (i === 0 || !l ? l : by + l))
    .join("\n");

function block(n: El): string[] {
  const h = /^h([1-6])$/.exec(n.tag);
  if (h) {
    const t = tidy(n.children.map(inline).join("")).replace(/\n+/g, " ");
    return t ? [`${"#".repeat(Number(h[1]))} ${t}`] : [];
  }
  switch (n.tag) {
    case "hr":
      return ["---"];
    case "pre": {
      const code = n.children.find((c): c is El => typeof c !== "string" && c.tag === "code");
      const cls = (code?.attrs.class ?? n.attrs.class ?? "").split(/\s+/).find((c) => /^(?:language|lang)-/.test(c));
      const lang = cls ? cls.replace(/^(?:language|lang)-/, "") : "";
      const text = rawText(code ?? n).replace(/\n$/, "");
      return [`\`\`\`${lang}\n${text}\n\`\`\``];
    }
    case "ul":
    case "ol": {
      let i = 0;
      const items: string[] = [];
      for (const c of n.children) {
        if (typeof c === "string") continue;
        if (c.tag !== "li") {
          items.push(...block(c));
          continue;
        }
        i += 1;
        const marker = n.tag === "ol" ? `${i}. ` : "- ";
        const body = blocks(c.children).join("\n");
        items.push(marker + indent(body, " ".repeat(marker.length)));
      }
      return items.length ? [items.join("\n")] : [];
    }
    case "blockquote": {
      const inner = blocks(n.children).join("\n\n");
      return inner ? [inner.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n")] : [];
    }
    case "tr": {
      const cells = n.children.filter((c): c is El => typeof c !== "string").map((c) => blocks(c.children).join(" "));
      const row = cells.filter(Boolean).join(" | ");
      return row ? [row] : [];
    }
    default:
      return blocks(n.children);
  }
}

/** HTML (a copied chat reply, a web page) as Markdown. The output never holds an HTML tag. */
export function htmlToMarkdown(html: string): string {
  if (typeof html !== "string" || !html) return "";
  const root = parse(html);
  return blocks(root.children)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
