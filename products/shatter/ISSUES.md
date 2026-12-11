# Shatter — Current Issues

Things blocking progress or needing Grant's input. Whoever hits one adds a row; never delete a row, mark it Resolved with how. (A) rows are assumptions the run uses until Grant answers.

| # | Raised by | Task | What's blocking or assumed | Status |
| --- | --- | --- | --- | --- |
| 1 | Planner (Irileth) | all | Placeholders for every START.md "What Grant still needs to provide" item: host PC `[host-pc]`, nodes `[pc-1]`–`[pc-3]`, Collide save folders = Collide's default (`Documents/Collide/Markups`), Claude Code project folders, sample sessions (marked samples), ports, sample summary and Summary request wording, Control rule (View only everywhere until Grant says) (RUN.md, Grant 2026-12-10). Grant: supply them when ready. | Open (A) |
| 2 | Planner (Irileth) | all | Architecture choices in `SPEC.md` "Architecture" (A): REST + Server-Sent Events on port 3600; peer pulls relayed by the host; Shatter imports Collide's design tokens read-only; `shatter save-summary`/`pin` write into the inbox, `open-port`/`sessions` use a local-only port 3601; inbox routing by front-matter `session:` or `<session>__` file name prefix; clipboard polled every 500 ms; task branches named `shatter/T<n>-<slug>`. Grant: confirm or change. | Open (A) |
