# Scramble icon brief

**Superseded 2026-12-13:** Grant supplied his own set: white speckle sine wave with spindles at the peak and trough on moss `#748464`, in `design/app-icons/Scramble/`, tokens rev 4. Status Draft until Grant marks it complete. The chevron brief below is kept for the record.

2026-12-13 · Grant. Read by the icon chat from `kit/new-app`, together with `design/app-icons/App_Icon_Design_Tokens.md` (branch `distill/run`). Where this brief and the tokens file disagree, the tokens file wins.

**Note for the icon chat:** the tokens file in the repo is still rev 3 (six apps). Hoard (`#9A7420`) and Burst (`#8F8793`) have icon sets in `design/app-icons/` but are not in the tokens file yet. Rev 4 adds Hoard, Burst and Scramble together.

## Identity

| Field | Value |
| --- | --- |
| App | Scramble (`scramble`) |
| What it is | Edits the agents' identity and team roles; people list, profiles, messenger |
| Position in order | Last, after Burst |
| Status | Draft until Grant marks it complete |

## Color (I1, Grant to pick)

`Draft (not yet approved by Grant):` remaining Aura colors that pass the 3 : 1 floor with `#F3F2EF`:

| Option | Ground | Contrast | Risk |
| --- | --- | --- | --- |
| a) Aura moss | `#748464` | 3.6 : 1 | Green family next to Shatter olive `#6C7464`; needs a strong motif to tell apart at 16 px |
| b) Aura cobalt | `#345CC4` | 5.4 : 1 | Blue family next to Collide `#4C87C4` |
| c) Aura signal red | `#CC0414` | 5.2 : 1 | Signal red is the failure colour in app UI (Burst status rules); as an accent it would clash |
| d) New color from a reference Grant supplies | — | check | — |

Recommendation: **a) moss**, because it is the only option that doesn't collide with a UI role, and the motif below is very different from Shatter's shards. Mark `#F3F2EF`, mono `#000000` on transparent.

## Motif (I2, Grant to confirm)

| Field | Value (Draft) |
| --- | --- |
| Concept | A "scramble" of a squadron: three speckle chevrons in a V formation climbing from bottom-left to top-right, the lead chevron solid, the trailing two dissolving into spray (agents launching on a task) |
| Origin of the speckle | Bottom-left corner (0.0, 1.0) |
| Falloff | Diagonal, along the climb direction; gamma about 1.2 |
| Density rules | Lead chevron p ≈ 0.95; second ≈ 0.7; third ≈ 0.45; light spray trail behind each; top-right corner beyond the lead mostly empty ground |
| What must survive at 16 px | The lead chevron and one trailing chevron |
| Must not look like | Burst's three diagonal streaks (Burst runs top-left to bottom-right as parallel streaks; Scramble climbs the other diagonal as pointed chevrons) or Shatter's radial shards |
| Reference image | none yet |

Alternative if Grant prefers the egg/letters sense of "scramble": a grid of speckle tiles with one tile lifted out of place (I2 option b).

## Deliverables (tokens §5)

```
design/app-icons/Scramble/
  scramble_gen.py
  white-on-moss/          favicon.ico (16/32/48), favicon.svg (32 grid), scramble-icon-512.svg (128 grid),
                          favicon-16/-32/-48/-180/-192/-512.png
  black-on-transparent/   same set, mark #000000, no tile
products/netting/desktop/icons/scramble.svg   32 grid, white-on-moss
```

Plus: tokens file rev 4 (order: Netting, Shatter, Collide, Frag, Jolt, Distill, Hoard, Burst, Scramble), `STATUS.md` row, preview sheet with every app in order.
