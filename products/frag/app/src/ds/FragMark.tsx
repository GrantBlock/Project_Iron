// The Frag mark (design/icons/frag-mark.svg, Grant's standard Frag icon, 2026-12-11), inline so it takes the text colour around it:
// fill="currentColor", never a picture file, never recoloured by hand, never redrawn. The path data is the design file's,
// unchanged (src/t1-package.test.ts checks it). Used in the header, the left sidebar, the empty session area and About.
import type { CSSProperties } from "react";

/** The path data of design/icons/frag-mark.svg, verbatim. */
export const FRAG_MARK_PATH =
  "M22 7h1v1h-1zM22 8h1v1h-1zM22 9h1v1h-1zM25 9h1v1h-1zM28 9h1v1h-1zM17 10h1v1h-1zM22 10h1v1h-1zM25 10h1v1h-1zM28 10h1v1h-1zM17 11h2v1h-2zM22 11h1v1h-1zM25 11h1v1h-1zM27 11h2v1h-2zM13 12h2v1h-2zM17 12h1v1h-1zM22 12h1v1h-1zM28 12h1v1h-1zM14 13h2v1h-2zM18 13h1v1h-1zM20 13h1v1h-1zM22 13h1v1h-1zM28 13h1v1h-1zM36 13h2v1h-2zM8 14h1v1h-1zM14 14h5v1h-5zM22 14h1v1h-1zM29 14h1v1h-1zM34 14h3v1h-3zM10 15h1v1h-1zM14 15h2v1h-2zM22 15h2v1h-2zM30 15h4v1h-4zM35 15h1v1h-1zM12 16h3v1h-3zM21 16h3v1h-3zM25 16h2v1h-2zM35 16h1v1h-1zM5 17h1v1h-1zM11 17h1v1h-1zM20 17h6v1h-6zM27 17h1v1h-1zM34 17h1v1h-1zM7 18h2v1h-2zM18 18h3v1h-3zM22 18h3v1h-3zM34 18h1v1h-1zM37 18h2v1h-2zM10 19h1v1h-1zM12 19h1v1h-1zM17 19h1v1h-1zM19 19h1v1h-1zM24 19h1v1h-1zM29 19h3v1h-3zM33 19h4v1h-4zM31 20h2v1h-2zM37 20h5v1h-5zM9 21h4v1h-4zM31 21h2v1h-2zM38 21h2v1h-2zM16 22h1v1h-1zM31 22h4v1h-4zM37 22h1v1h-1zM9 23h1v1h-1zM15 23h1v1h-1zM30 23h3v1h-3zM36 23h1v1h-1zM38 23h4v1h-4zM4 24h5v1h-5zM15 24h3v1h-3zM32 24h1v1h-1zM35 24h1v1h-1zM9 25h2v1h-2zM15 25h2v1h-2zM31 25h6v1h-6zM9 26h2v1h-2zM14 26h4v1h-4zM30 26h3v1h-3zM37 26h7v1h-7zM6 27h3v1h-3zM13 27h7v1h-7zM31 27h1v1h-1zM7 28h5v1h-5zM14 28h5v1h-5zM31 28h1v1h-1zM11 29h2v1h-2zM16 29h3v1h-3zM30 29h2v1h-2zM38 29h1v1h-1zM10 30h3v1h-3zM16 30h4v1h-4zM23 30h1v1h-1zM27 30h4v1h-4zM34 30h6v1h-6zM9 31h1v1h-1zM12 31h1v1h-1zM19 31h2v1h-2zM24 31h3v1h-3zM11 32h1v1h-1zM14 32h3v1h-3zM18 32h3v1h-3zM11 33h2v1h-2zM17 33h2v1h-2zM28 33h1v1h-1zM30 33h2v1h-2zM34 33h1v1h-1zM10 34h1v1h-1zM17 34h1v1h-1zM29 34h1v1h-1zM31 34h4v1h-4zM11 35h1v1h-1zM13 35h1v1h-1zM16 35h1v1h-1zM21 35h2v1h-2zM24 35h3v1h-3zM28 35h2v1h-2zM32 35h1v1h-1zM34 35h2v1h-2zM8 36h2v1h-2zM12 36h1v1h-1zM15 36h1v1h-1zM19 36h1v1h-1zM23 36h2v1h-2zM27 36h2v1h-2zM30 36h1v1h-1zM36 36h1v1h-1zM7 37h1v1h-1zM11 37h1v1h-1zM20 37h1v1h-1zM23 37h2v1h-2zM27 37h2v1h-2zM33 37h1v1h-1zM5 38h1v1h-1zM23 38h1v1h-1zM28 38h1v1h-1zM34 38h1v1h-1zM23 39h1v1h-1zM35 39h1v1h-1z";

export interface FragMarkProps {
  /** Width and height in px (the mark is square, a 48 × 48 grid). */
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** A name for screen readers; without one the mark is decorative (aria-hidden). */
  title?: string;
}

export function FragMark({ size = 28, className, style, title }: FragMarkProps) {
  return (
    <svg
      data-testid="frag-mark"
      className={className}
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="currentColor"
      shapeRendering="crispEdges"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      style={{ display: "block", flex: "none", ...style }}
    >
      <path d={FRAG_MARK_PATH} />
    </svg>
  );
}
