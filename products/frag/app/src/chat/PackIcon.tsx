// T10: a pack's icon.svg, inline, as given (never redrawn or recoloured). Only the bundled packs (products/frag/packs/, read at
// build time) can be shown: the component takes a pack id, never markup. The file is parsed as SVG with DOMParser (no
// innerHTML), then kept to drawing elements and attributes only (no script, foreignObject, event handlers, styles or outside
// links), and the parsed nodes are put into the page; the root only gets its size and aria-hidden (the name is shown beside it).
import { useLayoutEffect, useRef } from "react";
import { packById } from "../frag/character";

const SVG_NS = "http://www.w3.org/2000/svg";
const ELEMENTS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "clipPath", "mask", "linearGradient", "radialGradient", "stop", "text", "tspan"]);
const LOCAL_URL = /^url\(#[\w-]+\)$/;

/** A safe copy of an icon.svg's root, or null when the text is not an SVG. Exported for its test. */
export function parseIcon(text: string): SVGSVGElement | null {
  if (typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.namespaceURI !== SVG_NS || root.localName !== "svg") return null;
  const clean = (el: Element) => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      const v = a.value.trim();
      const drop =
        n.startsWith("on") ||
        n === "style" ||
        n === "href" ||
        n === "xlink:href" ||
        n === "role" ||
        n.startsWith("aria-") ||
        /javascript:|data:/i.test(v) ||
        (/url\(/i.test(v) && !LOCAL_URL.test(v));
      if (drop) el.removeAttributeNode(a);
    }
    for (const c of [...el.childNodes]) {
      if (c.nodeType === 1 && (c as Element).namespaceURI === SVG_NS && ELEMENTS.has((c as Element).localName)) clean(c as Element);
      else if (c.nodeType !== 3) c.parentNode?.removeChild(c); // comments, other elements, processing instructions
    }
  };
  clean(root);
  return root as unknown as SVGSVGElement;
}

const cache = new Map<string, SVGSVGElement | null>();
function iconOf(id: string): SVGSVGElement | null {
  if (!cache.has(id)) {
    const p = packById(id);
    cache.set(id, p ? parseIcon(p.icon) : null);
  }
  return cache.get(id) ?? null;
}

export interface PackIconProps {
  /** A bundled pack's id. */
  id: string;
  /** Width and height in px. */
  size?: number;
}

export function PackIcon({ id, size = 16 }: PackIconProps) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const icon = iconOf(id);
    if (!icon) {
      el.replaceChildren();
      return;
    }
    const svg = document.importNode(icon, true);
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    el.replaceChildren(svg);
  }, [id, size]);
  return <span ref={host} className="packicon" aria-hidden="true" data-pack-icon={id} />;
}
