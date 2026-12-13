# T5 — Prompt builder and packs

**Level:** Must · **Branch:** `frag/T5-prompt-packs` · **Covers:** D-A6, D-A11, D10, D11, D24, D25, R9–R11.

## Build
1. `products/frag/packs/{frag,thud,batter,quiver}/pack.json` + `icon.svg` (SPEC "Packs"). Frag: no character layer, the default Frag mark. Thud enabled with `[placeholder]` personality and motto; Batter and Quiver `enabled: false`. Art: the icon-canvas SVGs where they exist (`design/icon-canvas/thud-icon-512-*.svg`) copied, never redrawn; otherwise `[placeholder]` (A).
2. `src/frag/prompt.ts`: `buildPrompt({ pack, subject, context, question, history })` in the order shared rules → character (skipped for Frag, which says "no character voice") → subject notes → context (what the viewing area shows) → question. Shared rules: ≤ 3 sentences by default, separate seen from assumed, never invent screen details, answer as JSON `{ answer, seen[], assumed[] }`. The prototype's `RULES` text is the base wording.
3. Subjects: General, CAD, PLC/automation, Windows/software, Documents, each with prompt notes.
4. Packs loaded from the folder (editable without a rebuild, improvement 7); a broken pack is skipped with a warning.

## Acceptance
Unit: prompt order; Frag prompt has no name, motto or animal; Thud prompt has the character layer; switching packs keeps history; disabled packs not offered; broken pack skipped.
