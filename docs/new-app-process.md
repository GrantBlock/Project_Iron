# New app on Netting OS: process and prompts

2026-12-13 · Grant (process chat). How every Netting app goes from a name to a Project Iron run. It is drawn from how Jolt, Hoard, Distill and Burst were done. **Nothing is attached to any chat.** Every chat reads its inputs from the repo and pushes its outputs back (see "Where things live").

Replace `{{App}}` (display name), `{{app}}` (folder id, lower case), `{{PFX}}` (board prefix, 1–3 letters) and `{{accent}}` (hex) wherever they appear.

## The standard references (where the theme lives)

| What | Where in `grantblock/project_iron` | Branch to read from |
| --- | --- | --- |
| Icon system (colors, grids, speckle motifs, SVG structure, files per app) | `design/app-icons/App_Icon_Design_Tokens.md` | newest session branch (`distill/run` on 2026-12-13) |
| Icon status and rules (colored outside the app, `currentColor` inside) | `design/app-icons/STATUS.md` | same |
| UI theme (tokens, components, the 5 looks: Paper, Lichen, Ash, Slate, Dark) | `products/collide/design-system/` + Collide's `app/src/shell/` (`shell.css`, `aura.css`) | same |
| Shell layout every desktop app reuses | Collide: top tab bar, left sidebar, canvas, right sidebar, status bar; inside Netting OS it sits above the lower taskbar | same |
| Prototype host | `products/netting/desktop/` (README "Adding an app", `os/apps.js`, `icons/<id>.svg`) | same |
| SPEC.md + HANDOFF.md format | `products/burst/SPEC.md`, `products/burst/HANDOFF.md` (newest, cleanest copy of the Collide format) | same |
| Local / Shared rules | `docs/LOCAL-SHARED.md` | same |
| Agent tools split (Scramble / Rapid / Burst) | `docs/agent-tools.md` (new, in this kit) | — |
| Queue and run rules | `docs/run-queue.md`, `docs/app-roadmap.md`, `agents/teams.md` | same |

Blank templates: `docs/templates/new-app/`. Filled-in sets: `products/scramble/` and `products/rapid/`. Order: Scramble, then Rapid (Rapid reads Scramble's agents and teams).

## Where things live (so no chat needs attachments)

| What | Branch | Path |
| --- | --- | --- |
| This process, `docs/agent-tools.md`, blank templates `docs/templates/new-app/` | `kit/new-app` (then `development` once Grant merges PR) | `docs/` |
| Each new app's drafts (README, ICON-BRIEF, SPEC, HANDOFF, PROTOTYPE-BRIEF, PROMPTS) | `kit/new-app` | `products/{{app}}/` |
| Icon tokens, existing icon sets, Burst SPEC/HANDOFF, Netting OS desktop, Distill/Jolt boards | Newest session branch (`distill/run` on 2026-12-13) | `design/app-icons/`, `products/burst/`, `products/netting/desktop/` |
| Collide source, design system | `development` | `products/collide/` |

Every chat: clone `grantblock/project_iron` with push access, check out `kit/new-app`, fetch the reference branch read-only, and **push its outputs to `kit/new-app`** (icon sets to `design/app-icons/{{App}}/`, prototypes to `products/netting/desktop/apps/{{app}}/`). Grant merges `kit/new-app` into `development` with a pull request.

## The pipeline

| Step | Chat | Reads from the repo | Output (pushed) | Gate before the next step |
| --- | --- | --- | --- | --- |
| 0 | This file | Name, one-line purpose | `products/{{app}}/README.md` stub; app added to the **end** of the roadmap (rule 2026-12-12) | Name and purpose fixed |
| 1 | **Icon chat** | `products/{{app}}/ICON-BRIEF.md` + tokens file | `design/app-icons/{{App}}/` full set + generator script; tokens file bumped one rev with the new app; `products/netting/desktop/icons/{{app}}.svg` | You pick the icon from the preview sheet (status stays Draft) |
| 2 | **Plan chat** | `products/{{app}}/` drafts + tokens file | `products/{{app}}/SPEC.md` + `HANDOFF.md` (Draft), open questions `O1…` | **You answer every O-question** (or say "use the recommended defaults") |
| 3 | Plan chat, cont. | Your answers | SPEC/HANDOFF updated, answers table filled, board `{{PFX}}01…` approved | Board approved |
| 4 | **Prototype chat** | `products/{{app}}/` SPEC, HANDOFF, PROTOTYPE-BRIEF + `design/app-icons/{{App}}/` + Collide source | Design-canvas prototype artifact, each screen labelled with its SPEC section | Redlines done; you say "approved" |
| 5 | Prototype chat, cont. | — | Prototype copied to `products/netting/desktop/apps/{{app}}/` + `os/apps.js` entry; SPEC.md next draft with prototype-derived changes marked **(P)** and new open questions `P1…` | You answer P-questions |
| 6 | Planner session (Irileth) | — | Row added to the end of `docs/run-queue.md`, roadmap row, dated decisions in `docs/agentic-dev-plan.md` | Marked **Ready** in the queue |
| 7 | The run (night, 9 PM – 9 AM Central) | — | `PLAN.md`, `PROGRESS.md`, `tickets/{{PFX}}01.md…`, draft PR into `development` | — |
| 8 | You, on Windows | HANDOFF "Grant: test on Windows 11" | Feedback → next run's list | — |

Rules that apply at every step:
- **Ask, don't guess.** Every plan chat ends with numbered open questions in plain language, each with a recommended default.
- **Draft markers.** Decided = *(Grant YYYY-MM-DD)*. Recommendation = `Draft (not yet approved by Grant):`. Assumption = (A). Prototype-derived = (P).
- **Placeholders, not real values**, in anything that may reach the public repo: `[netting-host]`, `[pc-1]`…`[pc-3]`, `[{{app}}-port]`. Never the public Headscale host name.
- **Small redlines.** Prototypes stop after the first pass and change in small steps.
- **Every app shows Local and Shared; all AI goes through Netting core**; offline there are no AI actions unless the user connects Claude.
- **Same stack as Collide** (Electron + React/TypeScript, Collide shell, not Next.js). AGPLv3 with dual licensing unless you decide otherwise (Shatter and designengineering.ai are the proprietary exceptions).

---

## Prompt 1: Icon chat

```
I'm adding a new app to my Netting ecosystem: {{App}}, {{one-line purpose}}.
Make its icon set to the same spec as the others. Read design/app-icons/App_Icon_Design_Tokens.md and
design/app-icons/STATUS.md in grantblock/project_iron (branch distill/run), and look at two
existing generators (Distill/gen_distill.py, Burst/burst_gen.py) for the method. My brief is
products/{{app}}/ICON-BRIEF.md on branch kit/new-app. Push the finished set to kit/new-app.

- 128 grid icon-512.svg, 32 grid favicon.svg, own 48 and 16 grids (not downscaled), favicon.ico,
  PNG 16/32/48/180/192/512, in white-on-{{color name}} and black-on-transparent.
- Speckle pixel art only: density shows the form, no outlines.
- Check the ground against the existing grounds (contrast with #F3F2EF ≥ 3:1, and tell me if it is
  too close to another app's ground at 16 px).
- Show me a preview sheet with all the apps in order first, then iterate in small steps.
- When I approve: write the generator script, bump the tokens file one rev (add {{App}} to order,
  CSS, JSON, contrast table, motif table), and zip design/app-icons/{{App}}/ plus the 32-grid
  icons/{{app}}.svg for products/netting/desktop/.
```

## Prompt 2: Plan chat

```
I'm planning {{App}}, an app in my Netting ecosystem, and I need a handoff plan for the Project Iron
coders (repo grantblock/project_iron, home products/{{app}}/). Match the format of
products/burst/SPEC.md and HANDOFF.md (the Collide format) on branch distill/run. Starting drafts are
in products/{{app}}/ on branch kit/new-app (from docs/templates/new-app/); keep their structure,
fill them in, and push them back to kit/new-app.

Context (decided):
- Netting is my always-on, self-hosted Linux server (Headscale VPN, DERP relay) and the private AI
  orchestrator. Netting core does all AI processing for every app. Audience: people who want off
  Google/Apple/Microsoft; data lives only on your own server.
- Apps: Netting (OS + core), Shatter (homebase, proprietary), Collide (markup), Frag (sessions +
  contextual AI), Jolt (Local/Shared files + clipboard, .jolt format), Distill (notes), Burst (calendar
  and timeline), Scramble (agent identity and team roles), Rapid (agent workload and resource
  allocation), Hoard (mobile PWA), {{App}}.
- Every app shows Local and Shared; Jolt is the common file store and picker.
- Stack: same shell and build as Collide (Electron + React/TS, not Next.js). AGPLv3 dual licensing.
- Icon: {{icon one-liner}}, accent {{accent}} (design/app-icons/{{App}}/ on kit/new-app).
- {{App}}-specific decisions: {{list}}

Deliver the SPEC sections in the template (Goal, Run 1 scope vs later, domain + data model, UI,
integrations, Netting core APIs, tech stack, design system, storage, acceptance criteria, build
phases) and HANDOFF (board {{PFX}}01…, open decisions, Windows test steps).

Ask me the OPEN questions at the end in plain language, one recommended default each. Don't guess them.
```

## Prompt 3: Prototype chat

```
Build a clickable concept prototype of {{App}} from products/{{app}}/SPEC.md and HANDOFF.md on branch
kit/new-app in grantblock/project_iron. It's a design
reference for the Project Iron coders to compare their build against, not production code.
Follow products/{{app}}/PROTOTYPE-BRIEF.md.

- Netting OS desktop look: Collide's shell (sidebar, tab bar, header, status bar), Collide's
  Appearance pop-up with the 5 looks (Paper default, Lichen, Ash, Slate, Dark) and Settings cards.
  Read the real tokens from products/collide/design-system/ and app/src/shell/ in
  grantblock/project_iron, and match Jolt/Distill's left sidebar and tab bar.
- {{accent}} accent; icon from design/app-icons/{{App}}/ (colored outside the app, currentColor inside).
- Screens: {{screen list from SPEC UI}}. Label each with its SPEC section.
- Invented fixture data only, with placeholders [netting-host], [pc-1] to [pc-3].
- Design-canvas boards (.dc.html) so it drops into products/netting/desktop/apps/{{app}}/.
- After the first pass, stop and let me redline it. Iterate in small changes.
```

## Prompt 4: Prototype → Netting OS + spec sync (same prototype chat, after approval)

```
Approved. Now:
1. Package the boards for products/netting/desktop/apps/{{app}}/ with a support.js (copy
   apps/burst/support.js, map any /_blob ids), and give me the os/apps.js entry (id, name,
   ground {{accent}}, group "more", screens with w/h).
2. Rewrite SPEC.md as the next draft: keep every decided item, mark prototype-derived changes (P),
   add any tasks the prototype needs to the board, and list new questions P1… for me.
Push both to kit/new-app.
```

## Prompt 5: Queue it (Planner session)

```
You are Irileth. Read agents/teams.md, then agents/planner.md. {{App}}'s SPEC.md and HANDOFF.md are
approved (products/{{app}}/), prototype at products/netting/desktop/apps/{{app}}/. Add {{App}} Run 1
to the end of docs/run-queue.md and docs/app-roadmap.md, record the decisions as dated lines in
docs/agentic-dev-plan.md, and mark it Ready.
```
