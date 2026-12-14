# App Icon Design Tokens — Netting ecosystem

Icon system for Netting, Shatter, Collide, Frag, Jolt, Distill, Burst, Hoard and Scramble (rev 4, Dec 13, 2026; rev 4 adds Burst, Hoard and Scramble).
Colors come from the Aura design system unless noted. Paste this file into a new chat as the spec for the companion app.

## 1. Order

Always show the apps in this order: **Netting, Shatter, Collide, Frag, Jolt, Distill, Burst, Hoard, Scramble** (the same order as Netting OS `products/netting/desktop/os/apps.js`)

## 2. Color tokens

```css
:root {
  /* Marks (the speckle) */
  --icon-mark:        #F3F2EF;  /* warm white, used on every app except Frag */
  --icon-mark-frag:   #FFFFFF;  /* pure white, from Grant's supplied Frag SVG */
  --icon-mark-mono:   #000000;  /* black-on-transparent variant */

  /* App grounds (tile backgrounds) */
  --icon-netting:     #0B0B0A;  /* Aura black ink */
  --icon-shatter:     #6C7464;  /* Aura olive */
  --icon-collide:     #4C87C4;  /* steel blue (Collide's own; close to Aura cobalt #345CC4) */
  --icon-frag:        #5B3A29;  /* umber, from Grant's supplied Frag SVG (darker than Aura umber #7C6C5C) */
  --icon-jolt:        #E25822;  /* flame (Aura flame is #F45C04) */
  --icon-distill:     #5C7474;  /* Aura slate (Netting's previous ground) */
  --icon-burst:       #8F8793;  /* mauve */
  --icon-hoard:       #9A7420;  /* antique gold */
  --icon-scramble:    #748464;  /* Aura moss */
}
```

```json
{
  "order": ["netting", "shatter", "collide", "frag", "jolt", "distill", "burst", "hoard", "scramble"],
  "apps": {
    "netting": { "ground": "#0B0B0A", "mark": "#F3F2EF", "variant": "white-on-black",  "motif": "speckled spider web, radial from center" },
    "shatter": { "ground": "#6C7464", "mark": "#F3F2EF", "variant": "white-on-olive",  "motif": "shattered-glass shards radiating from center, filling to all four edges" },
    "collide": { "ground": "#4C87C4", "mark": "#F3F2EF", "variant": "white-on-blue",   "motif": "vertical speckle gradient, solid white at the top dissolving into blue" },
    "frag":    { "ground": "#5B3A29", "mark": "#FFFFFF", "variant": "white-on-umber",  "motif": "scattered burst ring radiating from center" },
    "jolt":    { "ground": "#E25822", "mark": "#F3F2EF", "variant": "white-on-flame",  "motif": "white glow from the bottom-center edge, fading radially into solid flame at the top" },
    "distill": { "ground": "#5C7474", "mark": "#F3F2EF", "variant": "white-on-slate",  "motif": "hard straight switch at the horizontal centerline; white top with slate bubble holes, slate bottom with white bubbles" },
    "burst":   { "ground": "#8F8793", "mark": "#F3F2EF", "variant": "white-on-mauve",  "motif": "three spindle streaks on the top-left to bottom-right diagonal: solid core, speckled rim and halo, dotted tails, loose diagonal spray" },
    "hoard":   { "ground": "#9A7420", "mark": "#F3F2EF", "variant": "white-on-gold",   "motif": "speckled Celtic stater: beaded rim around a triskele spiral" },
    "scramble":{ "ground": "#748464", "mark": "#F3F2EF", "variant": "white-on-moss",   "motif": "one sine wave (one full period, edge to edge on the centerline) with Burst-length spindles at the peak and trough; speckle denser the closer it is to the line" }
  },
  "mono": { "mark": "#000000", "ground": "transparent", "variant": "black-on-transparent" }
}
```

### White contrast on each ground (WCAG)

| App | Ground | Contrast with #F3F2EF |
|---|---|---|
| Netting | #0B0B0A | 17.6 : 1 |
| Shatter | #6C7464 | 4.3 : 1 |
| Collide | #4C87C4 | 3.4 : 1 |
| Frag | #5B3A29 | 10.1 : 1 (with #FFFFFF) |
| Jolt | #E25822 | 3.3 : 1 |
| Distill | #5C7474 | 4.5 : 1 |
| Burst | #8F8793 | 3.1 : 1 |
| Hoard | #9A7420 | 3.8 : 1 |
| Scramble | #748464 | 3.6 : 1 |

The marks are graphics, not text, so 3 : 1 is the floor. Use the ground colors for UI fills, and don't put small body text on Collide, Jolt, Burst or Scramble grounds.

Scramble moss and Shatter olive are the closest pair of grounds (CIEDE2000 ΔE 8.2; Shatter and Distill are 9.3). They are told apart at 16 px by the motif (Shatter mostly white, Scramble mostly moss), not by color alone.

## 3. Shape and grid tokens

| Token | Value |
|---|---|
| Tile shape | Rounded square (squircle-like), clipped |
| Corner radius | **22.5 % of tile width** (rx = 0.225 × size; 28.8 on a 128 grid, 7.2 on 32, 115 px at 512) |
| High-detail grid | **128 × 128** pixel grid, `<app>-icon-512.svg` |
| Favicon grid | **32 × 32**, `favicon.svg` |
| Small grids | 48 × 48 and 16 × 16, drawn on their own grid (not downscaled) |
| Pixel rendering | `shape-rendering="crispEdges"` on marks, `geometricPrecision` on the tile |
| Mark clipping | The mark is clipped to the rounded tile, so speckle can bleed off the edges |
| Style | 1-pixel speckle art; density shows the form, with no outlines or strokes |

### SVG structure (every icon)

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="512" height="512" shape-rendering="crispEdges">
  <defs><clipPath id="r"><rect width="128" height="128" rx="28.80"/></clipPath></defs>
  <rect width="128" height="128" rx="28.80" fill="{ground}" shape-rendering="geometricPrecision"/>  <!-- omit for mono -->
  <path fill="{mark}" clip-path="url(#r)" d="M{x} {y}h{w}v1h-{w}z ..."/>  <!-- one run per row segment -->
</svg>
```

## 4. Speckle motif tokens

Each pixel is lit (mark color) with probability *p*, drawn from a seeded random value. *r* is the distance from the origin, normalized so the farthest tile corner = 1.

| App | Origin (x, y as 0–1) | Falloff | Density rules |
|---|---|---|---|
| Netting | center (0.5, 0.5) | none; the web lines carry density | Speckled web threads plus a solid hub |
| Shatter | center (0.5, 0.5) | very shallow (gamma 0.2, reach 2.0) | Shard shapes are dense; spray between shards; shards zoomed 1.45× so they reach every corner |
| Collide | top edge | vertical | Solid white at the top, dissolving downward into blue |
| Frag | center (0.5, 0.48) | gamma 1.1 | Dense ring of burst fragments, light core (core 0.35), sparse outer spray |
| Jolt | bottom center (0.5, 1.0) | radial ramp (gamma 1.3) | ~45 % white overall; solid white at the bottom; rays only lightly weight the speckle (gain 0.45); speckle fades out between r 0.50 and 0.84, so the top arc is solid flame |
| Distill | horizontal centerline (y 0.5) | vertical, below the line only | Top half: p 0.96 with round slate bubble holes; bottom half: p 0.45·(1−t)³ + 0.02 (t = distance below the line, 0–1) with solid white bubbles; straight hard edge, no vessel. 48/32 snap p to solid/empty; 16 keeps one hole and one bubble, no speckle |
| Burst | top-left to bottom-right diagonal | distance from the streaks and the diagonal | Spindles (128 grid: half-length 15.5 px, half-width 6.8 px, taper 1.7) with solid core (0.72 of the half-width) and speckled rim (0.85); halo 6 px at 0.8; dense band along the diagonal (half-width 2.6 px, p 0.9); spray 0.30 within 30 px; field 0.07. Per-grid values in `Burst/burst_gen.py` |
| Hoard | center (0.5, 0.5) | none; the rim and spiral carry density | Beaded rim and triskele arms in speckle; see `Hoard/gen_hoard.py` |
| Scramble | the wave line | distance from the line and spindles | y = 0.5 + 0.21·sin(π(x − 0.5)/0.5), one period edge to edge; line at Burst's weight (128 grid: half-width 2.6 px, solid core, p 0.9 band); spindles at the peak and trough measured along the curve (half-length 15.5 px like Burst, half-width 8.5 px, 25 % wider than Burst's, taper 1.7), solid core, rim 0.85; halo 7 px at 0.85, spray 0.50·(1 − d/26)², field 0.06. 48/32 solid line; 16 has no speckle. Per-grid values in `Scramble/scramble_gen.py` |

Generic density formula used to generate Shatter, Frag and Jolt (Burst and Scramble use distance-to-geometry halo + spray instead; see their generators):

```
p = gain · D(shape) · clamp(reach − r, 0, 1)^gamma      // shape-weighted falloff
  + core · exp(−(r / 0.10)²)                             // bright center
  + spray · clamp(1 − r, 0, 1)^2.5                        // loose speckle
  + ramp · clamp(1 − r / ramp_r, 0, 1)^ramp_g             // gradient glow (Jolt)
p *= smoothstep(outer_r1 → outer_r0)                     // hard fade-out (Jolt)
D = 0.7·blur(shape, 0.9px) + 0.3·blur(shape, 3.5px)       // per-app mix overrides
```

## 5. Asset deliverables per app

```
<App>/
  white-on-<color>/          black-on-transparent/
    favicon.ico (16/32/48)     (same file set, mark #000000, no tile)
    favicon.svg (32 grid)
    <app>-icon-512.svg (128 grid)
    favicon-16.png, -32, -48, -180, -192, -512.png
```

## 6. Aura base tokens to pair with the icons in app UI

```css
:root {
  --aura-black:    #0B0B0A;  /* primary ink, Netting ground */
  --aura-white:    #FCFCFC;
  --aura-cream:    #F4F1EA;  /* on-accent text */
  --aura-graphite: #646C6C;
  --aura-slate:    #5C7474;  /* Netting's previous ground, Distill ground */
  --aura-olive:    #6C7464;
  --aura-moss:     #748464;  /* Scramble ground */
  --aura-umber:    #7C6C5C;
  --aura-cobalt:   #345CC4;
  --aura-flame:    #F45C04;
  --aura-lemon:    #ECD434;
  --aura-signal-red: #CC0414;
}
```

Per-app UI suggestion: the app's ground color for the accent or brand bar, Aura black ink for text, cream or paper (#E4E4E4) for surfaces, and the app's icon as a 32 px tile in the header.
