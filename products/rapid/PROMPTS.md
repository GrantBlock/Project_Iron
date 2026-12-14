# Rapid: ready-to-paste prompts

Run in order, each in a fresh chat. **Nothing to attach.** Every chat reads from `grantblock/project_iron` and pushes to branch `kit/new-app` (process: `docs/new-app-process.md`).

Run after Scramble's icon chat (tokens at rev 4) and after Scramble's plan chat (Rapid reads its agent data).

---

### Chat 1: Rapid icon

```
Clone grantblock/project_iron with push access and check out branch kit/new-app. I'm adding Rapid
to my Netting ecosystem: project management for the agents (workload and resource allocation). Make its icon set to the same spec as the others.
Read my brief at products/rapid/ICON-BRIEF.md (kit/new-app). Read the spec from branch distill/run:
design/app-icons/App_Icon_Design_Tokens.md, design/app-icons/STATUS.md, and the generators in
design/app-icons/Distill/ and Burst/ as the method. Brief summary: white on Aura cobalt #345CC4, a Venn diagram of three overlapping speckle circles with a solid centre.

- 128 grid rapid-icon-512.svg, 32 grid favicon.svg, own 48 and 16 grids, favicon.ico,
  PNG 16/32/48/180/192/512, white-on-color and black-on-transparent.
- Speckle pixel art only: density shows the form, no outlines.
- Check cobalt beside Collide #4C87C4 at 16 px and tell me if it's too close.
- Show me a preview sheet with all the apps in order first, then iterate in small steps.
- When I approve: commit rapid_gen.py and the set to design/app-icons/Rapid/, the 32-grid
  products/netting/desktop/icons/rapid.svg, and the tokens file bumped one rev
  (design/app-icons/App_Icon_Design_Tokens.md), then push to kit/new-app.
```

### Chat 2: Rapid plan

```
Clone grantblock/project_iron with push access and check out branch kit/new-app. I'm planning Rapid,
an app in my Netting ecosystem, and I need a handoff plan for the Project Iron coders. Starting drafts
are in products/rapid/ (README, SPEC, HANDOFF) on kit/new-app, with docs/agent-tools.md and
docs/new-app-process.md. Keep their structure and finish them. Match the format of
products/burst/SPEC.md and HANDOFF.md on branch distill/run. Check against docs/app-roadmap.md, docs/run-queue.md, agents/teams.md,
a real SPEC and HANDOFF board (products/jolt/), and products/scramble/SPEC.md.

Context (decided):
- Netting is my always-on, self-hosted Linux server and private AI orchestrator; Netting core does
  all AI. Data lives only on my server. Every app shows Local and Shared; Jolt is the file store.
- Agent tools: Scramble edits identity and team roles (friends list, messenger, LinkedIn);
  Rapid edits workload and resource allocation (Venn diagrams, task roadmaps, specifications,
  large goals: monday.com, Lucid); Burst edits the calendar and timeline.
- Rapid reads Scramble's Agent and Team data (products/scramble/SPEC.md) and Burst's Run data.
- Stack: same shell and build as Collide (Electron + React/TS, not Next.js).
- Icon and accent: design/app-icons/Rapid/ on kit/new-app.

Walk me through O1–O14 in the HANDOFF one at a time, in plain language, with your recommended
default. Then update SPEC.md and HANDOFF.md with my answers and push them to kit/new-app.
```

### Chat 3: Rapid prototype

```
Clone grantblock/project_iron with push access and check out branch kit/new-app. Build a clickable
concept prototype of Rapid from products/rapid/SPEC.md and HANDOFF.md (answered), following
products/rapid/PROTOTYPE-BRIEF.md. It's a design reference for the Project Iron coders to compare
their build against, not production code.

- Netting OS desktop look: Collide's shell, Appearance pop-up with the 5 looks (Paper default,
  Lichen, Ash, Slate, Dark) and Settings cards, from the real tokens in products/collide/
  (design-system/ and app/src/shell/, branch development). Match the Distill v2 / Jolt left
  sidebar and tab bar in products/netting/desktop/apps/distill/ (branch distill/run).
- Accent and icon from design/app-icons/Rapid/ (colored outside the app, currentColor inside).
- Boards 1–8 from the brief: roadmap, monday.com-style board, goals, spec coverage, Venn,
  capacity, draft plan, settings. Label each with its SPEC section.
- Invented fixture data only; [pc-1] to [pc-3], [netting-host].
- Design-canvas boards (.dc.html) for products/netting/desktop/apps/rapid/.
- After the first pass, stop and let me redline it. Iterate in small changes.
```

### Chat 3, after approval

```
Approved. Commit the boards to products/netting/desktop/apps/rapid/ with a support.js (copy
apps/burst/support.js from distill/run), add the os/apps.js entry (group "more"), rewrite
products/rapid/SPEC.md as the next draft with prototype-derived changes marked (P) and new
questions P1… for me, and push to kit/new-app.
```

### Chat 4: queue it (Planner)

```
You are Irileth. Read agents/teams.md, then agents/planner.md. Rapid's SPEC.md and HANDOFF.md are
approved (products/rapid/ on kit/new-app), prototype at products/netting/desktop/apps/rapid/.
Add Rapid Run 1 to the end of docs/run-queue.md and docs/app-roadmap.md (after Scramble), record the
decisions as dated lines in docs/agentic-dev-plan.md, and mark it Ready.
```
