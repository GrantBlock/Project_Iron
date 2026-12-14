// SPDX-License-Identifier: AGPL-3.0-only
// T7: a text with its matched ranges in `<mark data-testid="result-mark">` (the design's yellow mark).
import type { Range } from "./engine";

export function Marked({ text, ranges }: { text: string; ranges: Range[] }) {
  if (!ranges.length) return <>{text}</>;
  const out: (string | JSX.Element)[] = [];
  let at = 0;
  ranges.forEach(([a, b], i) => {
    if (a < at || b <= a) return;
    if (a > at) out.push(text.slice(at, a));
    out.push(
      <mark key={i} className="result-mark" data-testid="result-mark">
        {text.slice(a, b)}
      </mark>,
    );
    at = b;
  });
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}
