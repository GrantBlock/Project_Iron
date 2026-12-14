// T10: a pack's icon.svg, inline, as given (never redrawn or recoloured). Only the bundled packs (products/frag/packs/, read at
// build time) can be shown: the component takes a pack id, never markup. The file is parsed as SVG with DOMParser (no
// innerHTML), then kept to drawing elements and attributes only (no script, foreignObject, event handlers, styles or outside
// links), and the parsed nodes are put into the page; the root only gets its size and aria-hidden (the name is shown beside it).
import { useId, useLayoutEffect, useRef } from "react";
import { packById } from "../frag/character";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const XML_NS = "http://www.w3.org/XML/1998/namespace";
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
      const local = a.localName.toLowerCase();
      const v = a.value.trim();
      // href under any prefix (xlink:href, an aliased x:href, a plain href), every XLink attribute, xml:base.
      const drop =
        local.startsWith("on") ||
        local === "style" ||
        local === "href" ||
        a.namespaceURI === XLINK_NS ||
        (a.namespaceURI === XML_NS && local === "base") ||
        n === "xml:base" ||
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

/** Gives every id in the copy a per-instance suffix and points its local url(#…) references at the suffixed ids, so two
 *  copies of one icon on a page (Thud's clipPath "r") never share an id. Exported for its test. */
export function suffixIds(svg: Element, suffix: string): void {
  const all = [svg, ...svg.querySelectorAll("*")];
  const ids = new Set<string>();
  for (const el of all) {
    const v = el.getAttribute("id");
    if (v) {
      ids.add(v);
      el.setAttribute("id", `${v}-${suffix}`);
    }
  }
  if (!ids.size) return;
  for (const el of all)
    for (const a of [...el.attributes]) {
      const m = /^url\(#([\w-]+)\)$/.exec(a.value.trim());
      if (m && ids.has(m[1])) a.value = `url(#${m[1]}-${suffix})`;
    }
}

export function PackIcon({ id, size = 16 }: PackIconProps) {
  const host = useRef<HTMLSpanElement>(null);
  const suffix = `pi${useId().replace(/[^A-Za-z0-9]/g, "")}`;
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
    suffixIds(svg, suffix);
    el.replaceChildren(svg);
  }, [id, size, suffix]);
  return <span ref={host} className="packicon" aria-hidden="true" data-pack-icon={id} />;
}
