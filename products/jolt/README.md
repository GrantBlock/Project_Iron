# Jolt

Desktop file explorer (Local and Shared tabs), synced clipboard history and a file picker for the other apps. Priority 4 (`docs/app-roadmap.md`).

- Prototype: `design/prototype/index.html`, copied 2026-12-12 from Grant's "Jolt concept prototype" artifact (`TByD1feRyZ5U8TVpoB751U`, version 1797053243).
- Icon: draft, `design/app-icons/` (Rev 2).
- Brief: **no `START.md` yet** (Grant is writing it). A run starts only once it is here.

## Recorded for the brief (Grant 2026-12-12)

- **Conflict window (Grant 2026-12-12):** Jolt owns the conflict window the other apps use. It shows both versions, with buttons **Save as a copy**, **Merge** and **Overwrite** (the overwritten version goes to trash). Contract, Draft (not yet approved by Grant): `jolt.resolveConflict({ path, mine, theirs, baseRev })` → `copy | merge | overwrite`, through the Netting Agent on the PC.
- **Links, not copies (Grant 2026-12-12):** other apps insert Jolt files as links to the Jolt path, not as copies.
- **AI (Grant 2026-12-12):** Jolt's AI actions go through Netting core (`products/netting/README.md`); with no Netting host reachable, they show only if this PC is connected to Claude directly, otherwise they are hidden.
- **.jolt format:** Jolt SPEC ".jolt file format rev 3" (2026-12-12, not in this repo yet). Netting core's part is in `products/netting/README.md`. OPEN: .jolt conflicts use **Update / Merge**, this window uses **Save as a copy / Merge / Overwrite**; how the two fit is not decided.
