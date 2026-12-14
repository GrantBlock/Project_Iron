# Rapid icon brief

2026-12-13 · Grant. Read by the icon chat from `kit/new-app`, together with `design/app-icons/App_Icon_Design_Tokens.md` (branch `distill/run`) (rev 4 once Scramble's chat has bumped it). Where this brief and the tokens file disagree, the tokens file wins.

## Identity

| Field | Value |
| --- | --- |
| App | Rapid (`rapid`) |
| What it is | Edits the agents' workload and resource allocation: goals, roadmaps, specs, tasks, capacity |
| Position in order | Last, after Scramble |
| Status | Draft until Grant marks it complete |

## Color (I1, Grant to pick)

`Draft (not yet approved by Grant):` the Aura colors left after Scramble takes moss:

| Option | Ground | Contrast with `#F3F2EF` | Risk |
| --- | --- | --- | --- |
| a) Aura cobalt | `#345CC4` | 5.4 : 1 | Blue family next to Collide `#4C87C4`; cobalt is darker and more saturated |
| b) Aura graphite | `#646C6C` | 4.8 : 1 | Grey-green next to Distill slate `#5C7474` |
| c) Aura signal red | `#CC0414` | 5.2 : 1 | Signal red is the failure colour in app UI |
| d) New color from a reference Grant supplies | — | check | — |

Recommendation: **a) cobalt**. It has the best contrast, it has no UI role, and the Venn motif below looks nothing like Collide's vertical gradient. The icon chat checks it beside Collide at 16 px.

## Motif (I2, Grant to confirm)

| Field | Value (Draft) |
| --- | --- |
| Concept | A **Venn diagram**: three overlapping speckle circles (goals, agents, capacity); the shared centre is solid white |
| Origin of the speckle | Centre (0.5, 0.52) for the triple overlap |
| Density rules | One circle alone p ≈ 0.25; two overlapping ≈ 0.6; all three = solid; outside the circles, empty ground |
| What must survive at 16 px | The solid centre plus three light lobes |
| Must not look like | Frag's burst ring (Frag is a single ring with a light core; Rapid is three lobes with a solid core) |
| Reference image | none yet |

Alternative (I2 b): a roadmap of three stacked speckle bars of different lengths, like a Gantt chart.

## Deliverables (tokens §5)

```
design/app-icons/Rapid/
  rapid_gen.py
  white-on-cobalt/        favicon.ico (16/32/48), favicon.svg (32 grid), rapid-icon-512.svg (128 grid),
                          favicon-16/-32/-48/-180/-192/-512.png
  black-on-transparent/   same set, mark #000000, no tile
products/netting/desktop/icons/rapid.svg   32 grid, white-on-cobalt
```

Plus: tokens file +1 rev (Rapid added after Scramble), a `STATUS.md` row, and a preview sheet with every app in order.
