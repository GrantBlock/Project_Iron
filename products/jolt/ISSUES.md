# Jolt — Current Issues

Things blocking progress or needing Grant's input. Whoever hits one adds a row; never delete a row, mark it Resolved with how. (A) rows are assumptions the run uses until Grant answers.

| # | Raised by | Task | What's blocking or assumed | Status |
| --- | --- | --- | --- | --- |
| 1 | Planner (Irileth) | all | Branch (A): `jolt/run` was cut from `claude/netting-handoff` (the queue's newest planning branch, which includes `claude/lucid-ritchie-pz7zrd`) plus `origin/frag/run`, as the run prompt said. Other `claude/*` branches with unmerged commits (`eager-mayer-u0uvv2`, `intelligent-brown-2hlzyu`, `irileth-setup-guides`, `irileth-shatter-run2`, `modest-euler-bucvr2`, `practical-newton-utto9s`) were **not** merged. Grant: say if any of them should be. | Open (A) |
| 2 | Planner (Irileth) | all | Placeholders (A): Netting host `[netting-host]`, ports `[core-port]` `[agent-port]` (fakes pick a free port; app default Agent port 3800 (A), core port 3810 (A), both Draft), PCs `[pc-1]` `[pc-2]` `[pc-3]` as sample device names. Grant: give the real ports when Netting core and the Agent are specified (J9). | Open (A) |
| 3 | Planner (Irileth) | T1 | Icons (A): the white-on-flame set in `design/app-icons/Jolt/white-on-flame/` is the window, taskbar, installer and favicon icon; the in-app mark is `black-on-transparent/jolt-icon-512.svg` inline with `fill="currentColor"`. Never redrawn. `icon.ico` = the set's `favicon.ico`; `icon.png` = `favicon-512.png`. Grant: confirm. | Open (A) |
| 4 | Planner (Irileth) | T3 | Conflict window vs .jolt (Netting OPEN 3, A as SPEC): plain files show Save as a copy / Merge / Overwrite; .jolt items show Update / Merge. "Merge" for a plain text or Markdown file in Run 1 = a three-way line merge with conflict markers kept for the user to fix in Collide (A); for a binary file Merge is disabled with a reason. Grant: confirm. | Open (A) |
