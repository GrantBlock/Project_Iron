/* Netting OS app registry.
   To add an app: put its files in apps/<id>/ (a plain HTML page, a built web app, or design-canvas .dc.html
   files with a support.js beside them), add an icon to icons/<id>.svg, and add an entry here.
   Fields: id, name, ground (icon tile colour), group ("core" = Netting, Shatter, Collide, Frag, Jolt in that
   order; "more" = everything else), icon, about, source, size [w, h] of a new window, device ("phone" for a
   fixed phone frame), screens [{title, url, w?, h?}] (w and h = the design size, used by Fit). */
window.NETTING_APPS = [
 {
  "id": "netting",
  "name": "Netting",
  "ground": "#0B0B0A",
  "group": "core",
  "about": "The host that every app talks to. Hub for this desktop: installed apps, where each prototype came from, and the reference boards for Netting OS itself.",
  "source": "Built for this desktop, plus the Netting OS boards from the Shatter and Distill canvases",
  "size": [
   1040,
   700
  ],
  "screens": [
   {
    "title": "Hub",
    "url": "apps/netting/index.html"
   },
   {
    "title": "Netting OS taskbar board (Shatter canvas, 5)",
    "url": "apps/shatter/Netting.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "Netting OS taskbar part (Distill canvas)",
    "url": "apps/distill/Taskbar.dc.html",
    "w": 1440,
    "h": 48
   }
  ],
  "icon": "icons/netting.svg"
 },
 {
  "id": "shatter",
  "name": "Shatter",
  "ground": "#6C7464",
  "group": "core",
  "about": "Remote view of ports (VNC or web) with snips, a clipboard and files beside the live view.",
  "source": "Artifact: Shatter app design (design canvas, 9 boards)",
  "size": [
   1240,
   800
  ],
  "screens": [
   {
    "title": "1. Live view",
    "url": "apps/shatter/Main.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "1b. Take snip",
    "url": "apps/shatter/Active.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "1c. Panels collapsed",
    "url": "apps/shatter/Focus.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "1d. Add port",
    "url": "apps/shatter/Port.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "1e. New file",
    "url": "apps/shatter/Doc.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "2. Full-screen VNC with the floating snip bar",
    "url": "apps/shatter/FullScreen.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "3. Settings",
    "url": "apps/shatter/Settings.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "4. Suggested improvements",
    "url": "apps/shatter/Improvements.dc.html",
    "w": 1800,
    "h": 900
   }
  ],
  "icon": "icons/shatter.svg"
 },
 {
  "id": "collide",
  "name": "Collide",
  "ground": "#4C87C4",
  "group": "core",
  "about": "Snip a screen or open a PDF or Markdown file, mark it up with numbered callouts, save it.",
  "source": "collide-source-2026-12-12.zip: the real app (v0.1.2) built for the browser, plus its two HTML prototypes",
  "size": [
   1240,
   800
  ],
  "screens": [
   {
    "title": "App 0.1.2 (live build, sample Recents)",
    "url": "apps/collide/index.html?sample"
   },
   {
    "title": "Layout prototype",
    "url": "apps/collide-layout/index.html"
   },
   {
    "title": "Concept mockup (Phase 1)",
    "url": "apps/collide-concept/index.html"
   }
  ],
  "icon": "icons/collide.svg"
 },
 {
  "id": "frag",
  "name": "Frag",
  "ground": "#5B3A29",
  "group": "core",
  "about": "Desktop assistant: take a shot, then ask about it in a chat beside the viewing area.",
  "source": "Artifact: Frag prototype",
  "size": [
   1180,
   780
  ],
  "screens": [
   {
    "title": "Prototype",
    "url": "apps/frag/index.html"
   }
  ],
  "icon": "icons/frag.svg"
 },
 {
  "id": "jolt",
  "name": "Jolt",
  "ground": "#E25822",
  "group": "core",
  "about": "File explorer with Local and Shared tabs, a synced clipboard history and the picker other apps open.",
  "source": "Artifact: Jolt concept prototype",
  "size": [
   1180,
   780
  ],
  "screens": [
   {
    "title": "Prototype",
    "url": "apps/jolt/index.html"
   }
  ],
  "icon": "icons/jolt.svg"
 },
 {
  "id": "distill",
  "name": "Distill",
  "ground": "#5C7474",
  "group": "more",
  "about": "Markdown notes laid out as pages on a canvas, with templates and an AI pass that distills notes.",
  "source": "Artifact: Distill prototype v2 (design canvas, 8 screens)",
  "size": [
   1240,
   800
  ],
  "screens": [
   {
    "title": "1 · Editor",
    "url": "apps/distill/Main.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "2 · Search",
    "url": "apps/distill/Search.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "3 · Folder as database",
    "url": "apps/distill/Database.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "4 · Canvas page + pen",
    "url": "apps/distill/Canvas.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "5 · Distill AI, before / after",
    "url": "apps/distill/Distill.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "6 · Jolt file picker",
    "url": "apps/distill/JoltPicker.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "7 · Jolt conflict window",
    "url": "apps/distill/Conflict.dc.html",
    "w": 1440,
    "h": 900
   },
   {
    "title": "8 · Graph view",
    "url": "apps/distill/Graph.dc.html",
    "w": 1440,
    "h": 900
   }
  ],
  "icon": "icons/distill.svg"
 },
 {
  "id": "burst",
  "name": "Burst",
  "ground": "#8F8793",
  "group": "more",
  "about": "Planner for the agents’ nightly runs: a week of grouped hours, an action list, day, month and year views.",
  "source": "Artifact: Burst prototype (design canvas, 6 boards)",
  "size": [
   1240,
   800
  ],
  "screens": [
   {
    "title": "1 · Week planner: grouped hours + Action list",
    "url": "apps/burst/Main.dc.html",
    "w": 1440,
    "h": 1000
   },
   {
    "title": "2 · Day: agent day 7 AM → 7 AM, 10-day strip",
    "url": "apps/burst/Day.dc.html",
    "w": 1440,
    "h": 1000
   },
   {
    "title": "3 · Month overview",
    "url": "apps/burst/Month.dc.html",
    "w": 1440,
    "h": 1000
   },
   {
    "title": "4 · Year, 12-month grid",
    "url": "apps/burst/Year.dc.html",
    "w": 1440,
    "h": 1000
   },
   {
    "title": "5 · Last night: results + failed action",
    "url": "apps/burst/Failed.dc.html",
    "w": 1440,
    "h": 1000
   },
   {
    "title": "6 · Settings tab + Appearance: Dark look",
    "url": "apps/burst/Settings.dc.html",
    "w": 1440,
    "h": 1000
   }
  ],
  "icon": "icons/burst.svg"
 },
 {
  "id": "hoard",
  "name": "Hoard",
  "ground": "#9A7420",
  "group": "more",
  "device": "phone",
  "about": "The phone companion: pair over the tailnet, Jolt files and clipboard, Frag sessions, Scatter ports.",
  "source": "Artifact: Hoard mobile concept (design canvas, 8 phone screens)",
  "size": [
   440,
   860
  ],
  "screens": [
   {
    "title": "S0 Pair · Connection model",
    "url": "apps/hoard/Main.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S1 Home · Status + composer",
    "url": "apps/hoard/Home.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S2 Jolt · Files and Clipboard",
    "url": "apps/hoard/Shared.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S2a/S2b Markdown preview and edit",
    "url": "apps/hoard/Markdown.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S2c Upload photo to Jolt",
    "url": "apps/hoard/Camera.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S3 Frag · Sessions, Ask / Note",
    "url": "apps/hoard/Frag.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S4 Scatter · Mobile ports",
    "url": "apps/hoard/Ports.dc.html",
    "w": 402,
    "h": 874
   },
   {
    "title": "S4a Scatter port view · full screen",
    "url": "apps/hoard/Port.dc.html",
    "w": 402,
    "h": 874
   }
  ],
  "icon": "icons/hoard.svg"
 }
];
