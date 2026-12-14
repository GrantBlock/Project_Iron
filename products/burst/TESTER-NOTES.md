# Burst — Tester notes (checks agents can't do)

Lydia (Tester). Cloud runs use the fake Netting server; Electron tests run under `xvfb-run`. No Windows builds in the cloud.

## Windows 11 checks for Grant (after the run)
- [ ] `cd products/burst/app && pnpm install && pnpm electron:dev` starts Burst with the fixture week
- [ ] Week view shows the fixture runs at the right Central times; the now-line moves
- [ ] Lanes by device: the server PC lane shows the fixture overlap flagged
- [ ] Click a failed run: log tail, outputs (Open in Jolt), Open in Shatter and Send to Distill respond
- [ ] Restart: view, filters and lanes come back as left
- [ ] DPI 100 % and 150 %, second monitor: grid lines and blocks line up

## Per-task notes
(added by each task's report)
