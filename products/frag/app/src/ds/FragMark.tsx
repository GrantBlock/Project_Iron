// The Frag mark (design/icons/frag-mark.svg, the pixel octopus of D8), inline so it takes the text colour around it:
// fill="currentColor", never a picture file, never recoloured by hand, never redrawn. The path data is the design file's,
// unchanged (src/t1-package.test.ts checks it). Used in the header, the left sidebar, the empty session area and About.
import type { CSSProperties } from "react";

/** The path data of design/icons/frag-mark.svg, verbatim. */
export const FRAG_MARK_PATH =
  "M20 4h24v4h-24zM12 8h40v4h-40zM8 12h48v4h-48zM4 16h56v4h-56zM4 20h12v4h-12zM24 20h16v4h-16zM48 20h12v4h-12zM4 24h12v4h-12zM24 24h16v4h-16zM48 24h12v4h-12zM4 28h56v4h-56zM8 32h48v4h-48zM8 36h48v4h-48zM4 40h8v4h-8zM16 40h8v4h-8zM28 40h8v4h-8zM40 40h8v4h-8zM52 40h8v4h-8zM0 44h8v4h-8zM16 44h8v4h-8zM28 44h8v4h-8zM40 44h8v4h-8zM56 44h8v4h-8zM0 48h4v4h-4zM12 48h8v4h-8zM28 48h8v4h-8zM44 48h8v4h-8zM60 48h4v4h-4zM8 52h8v4h-8zM28 52h8v4h-8zM48 52h8v4h-8zM4 56h8v4h-8zM28 56h8v4h-8zM52 56h8v4h-8z";

export interface FragMarkProps {
  /** Width and height in px (the mark is square). */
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
      viewBox="0 0 64 64"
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
