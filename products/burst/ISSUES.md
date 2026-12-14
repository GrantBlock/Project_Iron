<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Burst issues

| # | Raised by | Task | What's blocking or assumed | Status |
| --- | --- | --- | --- | --- |
| 1 | Hrongar | B01 | (A) The design system's `tokens/fonts.css` loads Geist from Google Fonts (network). B01 imports the other token files only (colors, typography, spacing, effects), so the shell uses the system sans fallback and the CSP allows no font hosts. Proposed: ship licensed Geist files locally, then import them. | Open (needs Grant) |
| 2 | Hrongar | B01 | (A) Defaults not in the ticket: Lanes switch defaults to `off`; theme follows the system (Light/Dark), no Aura, no theme choice until B06. Header buttons Today ‹ › have no behaviour in B01. | Open (assumed) |
