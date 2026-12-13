// The Shatter mark (design/icons/shatter-mark.svg), inline so it takes the text colour around it (Grant 2026-12-10):
// fill="currentColor", never a picture file, never recoloured by hand, never redrawn. The path data is the design file's,
// unchanged (src/t1-package.test.ts checks it). Used in the header, the left sidebar, the empty session area and About.
import type { CSSProperties } from "react";

/** The path data of design/icons/shatter-mark.svg, verbatim. */
export const SHATTER_MARK_PATH =
  "M14 3h2v1h-2zM30 3h2v1h-2zM34 3h1v1h-1zM14 4h2v1h-2zM26 4h6v1h-6zM34 4h3v1h-3zM20 5h3v1h-3zM26 5h5v1h-5zM34 5h3v1h-3zM42 5h5v1h-5zM18 6h6v1h-6zM26 6h5v1h-5zM34 6h3v1h-3zM42 6h8v1h-8zM17 7h6v1h-6zM26 7h5v1h-5zM34 7h2v1h-2zM42 7h7v1h-7zM18 8h4v1h-4zM27 8h4v1h-4zM42 8h6v1h-6zM10 9h1v1h-1zM19 9h2v1h-2zM24 9h1v1h-1zM27 9h4v1h-4zM38 9h1v1h-1zM41 9h7v1h-7zM52 9h2v1h-2zM19 10h2v1h-2zM23 10h2v1h-2zM27 10h4v1h-4zM33 10h1v1h-1zM41 10h6v1h-6zM52 10h2v1h-2zM16 11h1v1h-1zM22 11h3v1h-3zM27 11h3v1h-3zM33 11h3v1h-3zM38 11h1v1h-1zM41 11h5v1h-5zM15 12h3v1h-3zM21 12h4v1h-4zM33 12h2v1h-2zM41 12h5v1h-5zM49 12h1v1h-1zM14 13h1v1h-1zM21 13h5v1h-5zM29 13h2v1h-2zM42 13h3v1h-3zM48 13h3v1h-3zM10 14h1v1h-1zM22 14h4v1h-4zM28 14h3v1h-3zM34 14h1v1h-1zM40 14h1v1h-1zM43 14h1v1h-1zM47 14h4v1h-4zM9 15h3v1h-3zM15 15h1v1h-1zM19 15h1v1h-1zM28 15h3v1h-3zM33 15h2v1h-2zM37 15h1v1h-1zM40 15h2v1h-2zM48 15h4v1h-4zM8 16h5v1h-5zM18 16h2v1h-2zM23 16h4v1h-4zM29 16h2v1h-2zM34 16h1v1h-1zM40 16h2v1h-2zM48 16h4v1h-4zM8 17h6v1h-6zM18 17h1v1h-1zM23 17h4v1h-4zM29 17h2v1h-2zM32 17h1v1h-1zM41 17h1v1h-1zM45 17h1v1h-1zM48 17h5v1h-5zM10 18h4v1h-4zM21 18h1v1h-1zM24 18h3v1h-3zM29 18h2v1h-2zM32 18h3v1h-3zM41 18h1v1h-1zM48 18h4v1h-4zM59 18h3v1h-3zM6 19h1v1h-1zM12 19h1v1h-1zM15 19h2v1h-2zM20 19h3v1h-3zM25 19h3v1h-3zM29 19h2v1h-2zM32 19h2v1h-2zM45 19h1v1h-1zM50 19h1v1h-1zM59 19h3v1h-3zM6 20h3v1h-3zM15 20h2v1h-2zM21 20h2v1h-2zM25 20h2v1h-2zM32 20h2v1h-2zM38 20h2v1h-2zM43 20h1v1h-1zM56 20h1v1h-1zM59 20h3v1h-3zM6 21h5v1h-5zM18 21h1v1h-1zM22 21h2v1h-2zM32 21h2v1h-2zM37 21h3v1h-3zM44 21h2v1h-2zM52 21h1v1h-1zM56 21h2v1h-2zM6 22h7v1h-7zM18 22h1v1h-1zM23 22h2v1h-2zM27 22h2v1h-2zM30 22h1v1h-1zM32 22h2v1h-2zM37 22h2v1h-2zM41 22h1v1h-1zM44 22h3v1h-3zM51 22h2v1h-2zM57 22h2v1h-2zM6 23h9v1h-9zM24 23h1v1h-1zM27 23h2v1h-2zM32 23h2v1h-2zM37 23h1v1h-1zM40 23h3v1h-3zM44 23h1v1h-1zM49 23h4v1h-4zM58 23h2v1h-2zM7 24h10v1h-10zM22 24h1v1h-1zM25 24h1v1h-1zM28 24h1v1h-1zM32 24h1v1h-1zM36 24h1v1h-1zM39 24h4v1h-4zM47 24h6v1h-6zM11 25h8v1h-8zM23 25h1v1h-1zM26 25h1v1h-1zM28 25h1v1h-1zM32 25h1v1h-1zM36 25h1v1h-1zM38 25h4v1h-4zM47 25h6v1h-6zM16 26h3v1h-3zM24 26h1v1h-1zM27 26h1v1h-1zM29 26h1v1h-1zM32 26h1v1h-1zM35 26h1v1h-1zM38 26h3v1h-3zM44 26h2v1h-2zM48 26h1v1h-1zM3 27h6v1h-6zM22 27h1v1h-1zM32 27h1v1h-1zM37 27h2v1h-2zM42 27h4v1h-4zM54 27h2v1h-2zM58 27h1v1h-1zM3 28h6v1h-6zM12 28h4v1h-4zM23 28h2v1h-2zM36 28h1v1h-1zM40 28h2v1h-2zM51 28h5v1h-5zM58 28h1v1h-1zM3 29h6v1h-6zM12 29h6v1h-6zM20 29h1v1h-1zM26 29h1v1h-1zM35 29h1v1h-1zM38 29h1v1h-1zM44 29h5v1h-5zM51 29h5v1h-5zM58 29h1v1h-1zM61 29h1v1h-1zM3 30h6v1h-6zM11 30h7v1h-7zM20 30h3v1h-3zM40 30h9v1h-9zM52 30h4v1h-4zM58 30h1v1h-1zM4 31h5v1h-5zM11 31h7v1h-7zM20 31h3v1h-3zM25 31h4v1h-4zM42 31h7v1h-7zM52 31h4v1h-4zM58 31h1v1h-1zM4 32h5v1h-5zM11 32h7v1h-7zM35 32h1v1h-1zM52 32h4v1h-4zM58 32h1v1h-1zM4 33h5v1h-5zM11 33h1v1h-1zM22 33h1v1h-1zM28 33h1v1h-1zM38 33h2v1h-2zM41 33h4v1h-4zM58 33h1v1h-1zM5 34h3v1h-3zM17 34h2v1h-2zM25 34h3v1h-3zM35 34h1v1h-1zM41 34h4v1h-4zM46 34h2v1h-2zM49 34h3v1h-3zM13 35h1v1h-1zM21 35h2v1h-2zM36 35h2v1h-2zM44 35h1v1h-1zM46 35h2v1h-2zM49 35h3v1h-3zM54 35h2v1h-2zM9 36h1v1h-1zM18 36h1v1h-1zM21 36h2v1h-2zM33 36h1v1h-1zM37 36h3v1h-3zM46 36h2v1h-2zM49 36h3v1h-3zM54 36h3v1h-3zM14 37h6v1h-6zM21 37h2v1h-2zM26 37h1v1h-1zM28 37h1v1h-1zM31 37h1v1h-1zM38 37h1v1h-1zM49 37h3v1h-3zM54 37h2v1h-2zM11 38h10v1h-10zM31 38h1v1h-1zM36 38h1v1h-1zM40 38h1v1h-1zM42 38h1v1h-1zM50 38h3v1h-3zM54 38h1v1h-1zM10 39h10v1h-10zM23 39h2v1h-2zM29 39h1v1h-1zM37 39h1v1h-1zM42 39h3v1h-3zM52 39h1v1h-1zM54 39h1v1h-1zM5 40h3v1h-3zM10 40h9v1h-9zM22 40h2v1h-2zM26 40h1v1h-1zM29 40h1v1h-1zM35 40h1v1h-1zM38 40h1v1h-1zM41 40h6v1h-6zM6 41h2v1h-2zM11 41h7v1h-7zM21 41h3v1h-3zM26 41h1v1h-1zM35 41h1v1h-1zM38 41h2v1h-2zM42 41h5v1h-5zM0 42h2v1h-2zM7 42h2v1h-2zM11 42h5v1h-5zM19 42h4v1h-4zM25 42h2v1h-2zM28 42h1v1h-1zM35 42h1v1h-1zM39 42h1v1h-1zM43 42h4v1h-4zM0 43h2v1h-2zM8 43h2v1h-2zM12 43h3v1h-3zM21 43h1v1h-1zM24 43h2v1h-2zM30 43h1v1h-1zM33 43h1v1h-1zM37 43h1v1h-1zM40 43h1v1h-1zM44 43h3v1h-3zM49 43h3v1h-3zM9 44h1v1h-1zM13 44h1v1h-1zM17 44h2v1h-2zM24 44h2v1h-2zM28 44h1v1h-1zM36 44h2v1h-2zM40 44h2v1h-2zM48 44h5v1h-5zM10 45h1v1h-1zM16 45h5v1h-5zM23 45h2v1h-2zM27 45h1v1h-1zM36 45h2v1h-2zM48 45h7v1h-7zM61 45h1v1h-1zM18 46h2v1h-2zM23 46h2v1h-2zM27 46h1v1h-1zM30 46h1v1h-1zM33 46h1v1h-1zM36 46h1v1h-1zM43 46h1v1h-1zM47 46h9v1h-9zM57 46h2v1h-2zM14 47h1v1h-1zM22 47h2v1h-2zM26 47h2v1h-2zM30 47h1v1h-1zM33 47h2v1h-2zM38 47h2v1h-2zM43 47h2v1h-2zM48 47h8v1h-8zM57 47h2v1h-2zM13 48h6v1h-6zM22 48h2v1h-2zM26 48h2v1h-2zM29 48h2v1h-2zM37 48h4v1h-4zM43 48h3v1h-3zM50 48h5v1h-5zM12 49h7v1h-7zM21 49h3v1h-3zM26 49h1v1h-1zM29 49h2v1h-2zM37 49h4v1h-4zM44 49h3v1h-3zM51 49h3v1h-3zM13 50h5v1h-5zM21 50h2v1h-2zM25 50h2v1h-2zM29 50h2v1h-2zM37 50h5v1h-5zM45 50h1v1h-1zM13 51h5v1h-5zM20 51h3v1h-3zM25 51h2v1h-2zM30 51h1v1h-1zM33 51h3v1h-3zM38 51h5v1h-5zM13 52h4v1h-4zM33 52h3v1h-3zM38 52h6v1h-6zM49 52h1v1h-1zM14 53h3v1h-3zM29 53h1v1h-1zM33 53h3v1h-3zM38 53h6v1h-6zM48 53h4v1h-4zM14 54h2v1h-2zM19 54h1v1h-1zM24 54h1v1h-1zM28 54h2v1h-2zM33 54h3v1h-3zM39 54h6v1h-6zM48 54h3v1h-3zM15 55h1v1h-1zM19 55h1v1h-1zM24 55h2v1h-2zM28 55h2v1h-2zM33 55h4v1h-4zM39 55h7v1h-7zM20 56h1v1h-1zM24 56h2v1h-2zM28 56h2v1h-2zM33 56h4v1h-4zM39 56h8v1h-8zM20 57h1v1h-1zM23 57h2v1h-2zM28 57h2v1h-2zM32 57h4v1h-4zM40 57h4v1h-4zM55 57h2v1h-2zM10 58h1v1h-1zM24 58h1v1h-1zM28 58h2v1h-2zM32 58h2v1h-2zM55 58h2v1h-2zM44 60h2v1h-2zM48 60h2v1h-2zM44 61h2v1h-2zM48 61h2v1h-2zM35 63h2v1h-2z";

export interface ShatterMarkProps {
  /** Width and height in px (the mark is square). */
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** A name for screen readers; without one the mark is decorative (aria-hidden). */
  title?: string;
}

export function ShatterMark({ size = 28, className, style, title }: ShatterMarkProps) {
  return (
    <svg
      data-testid="shatter-mark"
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
      <path d={SHATTER_MARK_PATH} />
    </svg>
  );
}
