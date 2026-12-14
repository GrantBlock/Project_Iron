# Claude Code session-end hook (sample)

This is a **sample**. Grant adds it to each Claude Code project folder (the folders listed in Shatter's Settings →
Claude Code project folders); Shatter does not change any project's settings itself.

When a Claude Code session ends, the `SessionEnd` hook runs `shatter save-summary`, which drops the session's
summary file into this PC's Shatter inbox (`%USERPROFILE%\Shatter\inbox\`). The Shatter app picks it up within a
few seconds and saves it to the session's `summaries/` folder on the Shatter host, with the source **Hook**. The
command needs no network and works while the app is closed (the inbox is read when the app starts).

## 1. Where the summary comes from

The hook does not write the summary; Claude does. Ask for it before the session ends, with the **Summary request**
text from Shatter's Session tab (Copy request), and ask Claude to write the reply to `SHATTER-SUMMARY.md` in the
project folder. A project's `CLAUDE.md` can say the same, so it happens every session:

```markdown
At the end of every session, write a Markdown summary of the session to SHATTER-SUMMARY.md in the project folder.
```

If the file is missing when the session ends, `shatter save-summary` exits 1 and nothing is sent.

## 2. The hook

Add this to the project's `.claude/settings.json` (merge it with the `hooks` already there). Replace
`[Session name]` with the Shatter session this project belongs to (its name, folder name or id; Shatter matches any
of them, case aside).

```json
{
  "hooks": {
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "shatter save-summary --session \"[Session name]\" SHATTER-SUMMARY.md"
          }
        ]
      }
    ]
  }
}
```

- Claude Code runs the hook in the project folder, so the relative file name works in either shell (cmd or bash).
- `shatter` is installed with the Shatter app (see the tester notes for Windows). Run `shatter --help` to check it
  is on the PATH.
- The file lands in the inbox as `[Session name]__SHATTER-SUMMARY.md`; a session name may not hold `/`, `\` or `__`.
- A summary that names a session Shatter does not have goes to **Unsorted** (`inbox\unsorted\`), and one that looks
  like it holds a password or key is refused (`inbox\refused\`); neither reaches the host.
- To name the session inside the file instead, start the summary with front-matter:

```markdown
---
session: "[Session name]"
source: hook
---
# Session summary
```

## Exit codes

`0` saved to the inbox · `1` failed (file missing, unreadable or empty) · `2` usage error · `3` the app is not
reachable (only `sessions` and `open-port` need the app).
