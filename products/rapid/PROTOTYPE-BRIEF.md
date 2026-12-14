# Rapid prototype brief

2026-12-13 · Grant. Read by the prototype chat from `kit/new-app`, with this folder's `SPEC.md` and `HANDOFF.md` (answered) and the icon set in `design/app-icons/`.md`, `HANDOFF.md` (answered), the icon zip and the Collide source zip. The prototype is a **design reference** for the coders' reference specs and screenshot diff (A12, 2 %), not production code.

## Look

Same fixed look as every Netting desktop app (see `docs/templates/new-app/PROTOTYPE-BRIEF.template.md` → Look): Collide shell, Jolt/Distill left sidebar and tab bar, the 5 looks, Collide tokens only, plus the Rapid accent (Draft cobalt `#345CC4`). Modelled on Venn diagrams, task roadmaps, specifications and large goals (monday.com, Lucid) *(Grant 2026-12-13)*.

## Screens (one board each, labelled "SPEC § …")

| # | Board | SPEC section | States to show |
| --- | --- | --- | --- |
| 1 | Main: Roadmap timeline | UI → Roadmap | Queue items 1–7 + Scramble, Rapid; one dependency arrow; draft with 3 edits |
| 2 | Tasks board (monday.com style) | UI → Tasks | Grouped by assignee; T7 selected in the right sidebar |
| 3 | Goals | UI → Goals | App goals + one goal of Grant's own, with progress |
| 4 | Specs coverage | UI → Specs | Jolt SPEC: tasks × A-rows, one uncovered row, one open question |
| 5 | Venn: lanes | UI → Venn | Two teams' tasks overlapping on one folder (clash) |
| 6 | Capacity | UI → Capacity | Main 62 %, Work 81 % over the 75 % line, windows left to Monday reset |
| 7 | Draft plan → Send to Irileth | UI → Draft plan | Diff of `run-queue.md` + the Planner prompt |
| 8 | Settings | UI → Settings | Appearance pop-up open |

## Fixture data

- Invented only, in the shape of the real files: apps and runs from `docs/run-queue.md`, board IDs (T, B, H, SC, RA), agents and teams from `agents/teams.md`; `[pc-1]`–`[pc-3]`, `[netting-host]`, `[rapid-port]`.

## Format and process

- Design-canvas artboards (`*.dc.html` + `canvas.json`), Burst pattern; `window.__rapid.state()` for tests; ready for `products/netting/desktop/apps/rapid/` with `support.js` and an `os/apps.js` entry (group "more", after Scramble).
- First pass, stop, redline in small steps; on approval package for Netting OS and rewrite SPEC.md as draft v2 with (P) changes and P-questions.
