# Test hook: `window.__designer.state()`

Read-only. Reads the existing DOM and returns a plain object; it changes nothing. Present in the prototype copy (one marked `<script>` block at the end of `<body>`, "Test hook for the Designer run (read-only, added 2026-12-10)") and, in D02 part 2 / D03 onward, in the app. Specs use only this hook and visible UI.

```ts
{
  version: string,                 // the current version's name, e.g. "Original", "Alternative A"
  versions: string[],              // version names in strip order, e.g. ["Original", "Alternative A", "Alternative B"]
  parts: [{                        // the Parts list, in model order
    name: string,                  // "Frame", "Roller bed", ...
    bodies: number,                // body count shown on the row ("10 bodies", "1 body")
    shown: boolean                 // false while hidden with the eye
  }],
  selected: string | null,         // name of the selected part; null when none
  hidden: string[],                // names of hidden parts, in list order
  view: 'iso' | 'front' | 'top' | 'right' | null, // the pressed standard-view button; null after orbiting by drag or arrow keys
  display: 'shaded' | 'wire',
  camera: { yaw: number, pitch: number } | null,  // degrees, rounded. Iso -35/24, Front 0/0, Top 0/90, Right -90/0
  tab: 'chat' | 'parts' | 'details',
  details: {
    title: string,                 // version name when nothing is selected, else the part name
    rows: Record<string, string>   // label -> value, reported whichever tab is open (not only on Details). Nothing selected: Parts, Bodies, "Size L × W × H", Units.
                                   // A part selected: Bodies, "Size L × W × H" (e.g. "2,400 × 780 × 700 mm"), Material
  },
  messages: [{ role: 'user' | 'assistant', text: string }], // the chat thread; text is the message body only (no "You" label, no reference chip)
  busy: boolean,                   // a reply is pending (the prototype derives it: the last message is the user's)
  phone: boolean,                  // the phone layout is in use (bottom dock composer, no sidebar)
  canvas: { width: number, height: number } | null // CSS pixel size of the 3D view
}
```

Notes for the app:
- `camera` uses the prototype's convention: yaw is the turn around the vertical axis, pitch the tilt; Front looks along the depth axis. The app computes it from its Three.js camera and the orbit target and rounds to whole degrees.
- `details.rows` (and `details.title`) are reported whichever tab is open: the app keeps them current even while Chat or Parts is shown.
- `busy` must be `true` from the moment a message is sent until the reply is in the thread.
- Sizes are whole millimetres with a thousands comma, `L × W × H` (L = length along x, W = depth, H = height), followed by ` mm`.
