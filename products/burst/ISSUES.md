# Burst — Current Issues

Things blocking progress or needing Grant's input. Never delete a row; mark it Resolved with how. (A) rows are assumptions the run uses until Grant answers (Grant 2026-12-13: use the (A) defaults for now).

| # | Raised by | Task | What's blocking or assumed | Status |
| --- | --- | --- | --- | --- |
| 1 | Planner (Irileth) | all | Branch (A): `burst/run` cut from `5b28856` (the planning commit) with `origin/distill/run` and `origin/hoard/run` merged, as the run prompt said, instead of HANDOFF's `burst/run-1` from `development`. Task branches `burst/B<nn>-*` (not `task/B*`). | (A) |
| 2 | Planner (Irileth) | all | Models (A, run queue): Planner and Coder Opus 5.5, Tester and Reviewer Sonnet (HANDOFF "Run setup" said Opus for all; the queue rules replace it). | (A) |
| 3 | Planner (Irileth) | B02 | API (A): path prefix `/api`, device token `Bearer`, fake port from config/env, real port `[burst-port]` (O11). Responses are plain JSON arrays/objects; times ISO-8601 UTC. | (A) |
| 4 | Planner (Irileth) | B07 | Integration calls (A, Draft (not yet approved by Grant)): Open in Jolt, Open in Shatter and Send to Distill go through Netting core contract endpoints `POST /api/integrations/{jolt,shatter,distill}/…`, recorded by the fake. | (A) |
| 5 | Planner (Irileth) | B01 | Prototype vs spec: the prototype's boards (Week planner with grouped hours + Action list, Day 7 AM → 7 AM, Year) go beyond SPEC's views; Run 1 follows SPEC (Day, Week, Month, Lanes) and the prototype's look. Year view and Action list are not in Run 1 (A). | (A) |
| 6 | Planner (Irileth) | B10 | No Radicale in the cloud box: the CalDAV fixture is served by the fake server (A). | (A) |
| 7 | Coder (Hrongar) | B01 | (A) The design system's `tokens/fonts.css` loads Geist from Google Fonts (network). B01 imports the other token files only (colors, typography, spacing, effects), so the shell uses the system sans fallback and the CSP allows no font hosts. Proposed: ship licensed Geist files locally, then import them. | (A) Open (needs Grant) |
| 8 | Coder (Hrongar) | B01 | (A) Defaults not in the ticket: Lanes switch defaults to `off`; theme follows the system (Light/Dark), no Aura, no theme choice until B06. Header buttons Today ‹ › have no behaviour in B01. | (A) |
| 9 | Coder (Hrongar) | B02 | (A) Fake/contract defaults not in the ticket: conflict `rule` ids `device-concurrency`, `account-budget`, `branch-write`, `busy-or-business-hours`, `missed-or-overrun` (Draft, O7); `POST /api/run-events` for an unknown runId is 404 (real core would create the run from an occurrence); default fake clock `2026-12-16T15:30:00Z`; `links.issue`/`pullRequest` are full github.com URLs, `links.branch` is a branch name; Agent `source.type` is free text (SPEC gives no enum). SPEC `Event` has no busy/free field, so the "personal event marked busy" rule cannot be read from data; proposed: add `busy?: boolean` to Event (needs Grant). | (A) Open (needs Grant) |
