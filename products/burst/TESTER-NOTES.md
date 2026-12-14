# Burst — Tester notes (checks agents can't do)

Lydia (Tester). Cloud runs use the fake Netting server; Electron tests run under `xvfb-run`. No Windows builds in the cloud.

## Windows 11 checks for Grant (after the run)
- [ ] `cd products/burst/app && pnpm install && pnpm electron:dev` starts Burst with the fixture week
- [ ] Week view shows the fixture runs at the right Central times; the now-line moves
- [ ] Lanes by device: the server PC lane shows the fixture overlap flagged
- [ ] Click a failed run: log tail, outputs (Open in Jolt), Open in Shatter and Send to Distill respond
- [ ] Restart: view, filters and lanes come back as left
- [ ] DPI 100 % and 150 %, second monitor: grid lines and blocks line up
- [ ] B06 settings.json: change view to Month, untick an agent, pick Local, quit and start again: all three come back; `%APPDATA%\Burst\settings.json` exists (delete it: Burst starts on Week, Shared, all agents)
- [ ] B10 Calendars: in the sidebar, turn the personal calendar off and on: its events (Dentist, Holiday party) hide and show in Week and Day, blocks do not move
- [ ] B08 live updates: with the fake running, post a run event (see `products/burst/hooks/README.md` "try it"): the block changes status with no reload; stop the fake: no error dialog, it reconnects when the fake is back
- [ ] B07 GitHub links: in a run's detail panel, Issue / pull request / branch open in your default browser, not inside Burst; nothing else opens a window
- [ ] B12 no outbound calls: with Windows Defender Firewall logging on (or Resource Monitor > Network), run Burst for 5 minutes and click through Week, Day, Month and a run: the only connections are to 127.0.0.1 (the fake / Netting); none to Google (gvt1.com, googleapis.com), Microsoft or a CDN
- [ ] B12 speed: Week with many runs scrolls and switches weeks with no visible lag; Month ‹ › steps feel instant

## Per-task notes
(added by each task's report)
