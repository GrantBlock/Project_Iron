// Markdown preview, in-house (PLAN "Dependencies": `marked` with HTML escaped, or in-house; Hrongar chose in-house
// for H5, A). It builds React elements, never an HTML string, so raw HTML in a file is always shown as literal text
// and nothing in it can become an element or run. Supported: ATX headings, paragraphs, bold, italic, inline code,
// fenced and indented code, bullet and numbered lists (with [ ] / [x] task boxes shown as text), block quotes, rules,
// and links whose target is http(s): or mailto: (anything else, javascript: included, stays text).
import type { ReactNode } from "react";

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "code"; text: string }
  | { t: "ul" | "ol"; items: string[] }
  | { t: "quote"; text: string }
  | { t: "hr" };

const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBER = /^\s{0,3}\d{1,9}[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s{0,3}(```|~~~)/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push({ t: "code", text: body.join("\n") });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      out.push({ t: "h", level: h[1].length, text: h[2] });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ t: "hr" });
      i++;
      continue;
    }
    if (/^( {4}|\t)/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && (/^( {4}|\t)/.test(lines[i]) || !lines[i].trim())) body.push(lines[i++].replace(/^( {4}|\t)/, ""));
      out.push({ t: "code", text: body.join("\n").replace(/\n+$/, "") });
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) body.push(QUOTE.exec(lines[i++])![1]);
      out.push({ t: "quote", text: body.join(" ") });
      continue;
    }
    const list = BULLET.test(line) ? "ul" : NUMBER.test(line) ? "ol" : null;
    if (list) {
      const re = list === "ul" ? BULLET : NUMBER;
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        const m = re.exec(lines[i]);
        if (m) items.push(m[1]);
        else if (items.length) items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      out.push({ t: list, items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !HEADING.test(lines[i]) && !FENCE.test(lines[i]) && !BULLET.test(lines[i]) && !QUOTE.test(lines[i])) {
      para.push(lines[i++].trim());
    }
    out.push({ t: "p", text: para.join(" ") });
  }
  return out;
}

const SAFE_HREF = /^(https?:\/\/|mailto:)/i;

/** Inline markup is parsed only in blocks up to this length; a longer one is shown as plain text, so a hostile
 *  one-paragraph file cannot make the (quadratic in the worst case) scan freeze the tab (review r1, nit 2). */
export const INLINE_MAX = 4000;

/** Inline markup to React nodes. Plain text stays strings (React escapes them). */
export function inline(text: string, key = "i"): ReactNode[] {
  if (text.length > INLINE_MAX) return [text];
  const out: ReactNode[] = [];
  let buf = "";
  let n = 0;
  const flush = () => {
    if (buf) out.push(buf);
    buf = "";
  };
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^`([^`]+)`/.exec(rest))) {
      flush();
      out.push(<code key={`${key}-${n++}`}>{m[1]}</code>);
      i += m[0].length;
    } else if ((m = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(rest)) && (m[1] === "**" || !/\w/.test(text[i - 1] ?? ""))) {
      flush();
      out.push(<strong key={`${key}-${n++}`}>{inline(m[2], `${key}-${n}`)}</strong>);
      i += m[0].length;
    } else if ((m = /^(\*|_)(?=\S)([^*_]*?\S)\1(?!\1)/.exec(rest)) && (m[1] === "*" || !/\w/.test(text[i - 1] ?? ""))) {
      flush();
      out.push(<em key={`${key}-${n++}`}>{inline(m[2], `${key}-${n}`)}</em>);
      i += m[0].length;
    } else if ((m = /^\[([^\]]+)\]\(([^()\s]+)\)/.exec(rest))) {
      flush();
      if (SAFE_HREF.test(m[2])) {
        out.push(
          <a key={`${key}-${n++}`} href={m[2]} target="_blank" rel="noopener noreferrer">
            {inline(m[1], `${key}-${n}`)}
          </a>,
        );
      } else {
        out.push(m[0]); // not a safe link: the whole thing stays text
      }
      i += m[0].length;
    } else {
      buf += text[i++];
    }
  }
  flush();
  return out;
}

const TASK = /^\[( |x|X)\]\s+/;

export function Markdown({ source }: { source: string }) {
  return (
    <>
      {parseBlocks(source).map((b, k) => {
        switch (b.t) {
          case "h": {
            const H = `h${b.level}` as "h1";
            return <H key={k}>{inline(b.text, `b${k}`)}</H>;
          }
          case "p":
            return <p key={k}>{inline(b.text, `b${k}`)}</p>;
          case "code":
            return (
              <pre key={k}>
                <code>{b.text}</code>
              </pre>
            );
          case "quote":
            return <blockquote key={k}>{inline(b.text, `b${k}`)}</blockquote>;
          case "hr":
            return <hr key={k} />;
          default: {
            const L = b.t;
            return (
              <L key={k}>
                {b.items.map((it, j) => {
                  const task = TASK.exec(it);
                  return (
                    <li key={j}>
                      {task ? <span className="md-task">{task[1] === " " ? "☐ " : "☑ "}</span> : null}
                      {inline(task ? it.slice(task[0].length) : it, `b${k}-${j}`)}
                    </li>
                  );
                })}
              </L>
            );
          }
        }
      })}
    </>
  );
}
