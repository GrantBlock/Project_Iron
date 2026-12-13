# Jolt — Tester notes (checks for Grant on Windows)

Lydia (Tester) and the Planner add a line for every check the cloud cannot run. Grant ticks them on his PCs.

## From the run start
- [ ] T10: the offline installer installs and runs on Windows against the fakes (`JOLT_FAKES=1`, A).
- [ ] Icons show in the window, taskbar, tray and installer (white-on-flame set).
- [ ] Windows clipboard private flags (SPEC Security 1) are the Agent's job (J9, built later); Jolt only shows what the fake Agent sends in Run 1.
