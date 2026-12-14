# {{App}} icon brief

{{date}} · Grant. Read by the icon chat from `kit/new-app`, together with `design/app-icons/App_Icon_Design_Tokens.md` (branch `distill/run`). Everything here must fit the tokens file; where it doesn't, the tokens file wins.

## Identity

| Field | Value |
| --- | --- |
| App | {{App}} (`{{app}}`) |
| What it is (one line) | {{purpose}} |
| Position in order | After {{previous app}} (new apps go on the end) |
| Status | Draft until Grant marks it complete |

## Color

| Token | Value | Check |
| --- | --- | --- |
| `--icon-{{app}}` (ground) | {{hex}} | Contrast with `#F3F2EF` ≥ 3 : 1 (graphic floor); not confusable at 16 px with: Netting `#0B0B0A`, Shatter `#6C7464`, Collide `#4C87C4`, Frag `#5B3A29`, Jolt `#E25822`, Distill `#5C7474`, Hoard `#9A7420`, Burst `#8F8793` |
| Mark | `#F3F2EF` (warm white) | — |
| Mono | `#000000` on transparent | — |
| Source | Aura palette / sampled from Grant's reference / new | — |

## Motif

| Field | Value |
| --- | --- |
| Concept | {{what the picture is, in one sentence}} |
| Origin of the speckle | {{center / bottom edge / top edge / diagonal / centerline}} |
| Falloff | {{radial / vertical / none, gamma, reach}} |
| Density rules | {{where it is solid, where it sprays, where it is empty}} |
| What must survive at 16 px | {{the one shape that has to read in a browser tab}} |
| Must not look like | {{the nearest existing icon, and how to stay distinct}} |
| Reference image | {{path in the repo / none}} |

## Deliverables (tokens §5)

```
design/app-icons/{{App}}/
  {{app}}_gen.py                       generator (seeded, reruns identically)
  white-on-{{color}}/  favicon.ico (16/32/48), favicon.svg (32 grid), {{app}}-icon-512.svg (128 grid),
                       favicon-16/-32/-48/-180/-192/-512.png
  black-on-transparent/  same set, mark #000000, no tile
products/netting/desktop/icons/{{app}}.svg   32 grid, white-on-color
```

Plus: tokens file +1 rev ({{App}} added to §1 order, §2 CSS + JSON + contrast table, §4 motif table), `STATUS.md` row, preview sheet of all apps in order.
