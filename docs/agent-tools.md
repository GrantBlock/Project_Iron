# Agent tools: Scramble, Rapid, Burst

2026-12-13 · Grant. Three Netting apps manage the agents. Each one **edits** one thing and only **reads** the rest. They share one agent and run data set in Netting core.

| App | Edits *(Grant 2026-12-13)* | Modelled on *(Grant 2026-12-13)* | Question it answers |
| --- | --- | --- | --- |
| **Scramble** | The agents' **identity and team roles**: name, profile, role, team, personality, skills, memory, prompt | A friends list, messenger and LinkedIn profile (Slack, Teams, LinkedIn) | *Who* is on the team and what is each one like? |
| **Rapid** | The agents' **workload and resource allocation**: which agent and account works on which goal, task and run, and how much capacity is left | Venn diagrams, task roadmaps, specifications and large goals (monday.com, Lucid) | *What* is each agent working on, and is the load right? |
| **Burst** | The **calendar and timeline**: when runs happen | A calendar | *When* does the work happen? |

## Who owns which data (Draft (not yet approved by Grant))

| Data | Owner (writes) | Readers |
| --- | --- | --- |
| Agent (name, avatar, role, team, files, presence) | Scramble | Rapid, Burst |
| Role and team (labels, branch prefix, reviews-team) | Scramble | Rapid, Burst |
| Goal, roadmap item, spec link, task (ticket), assignment | Rapid | Scramble (profile "working on"), Burst |
| Account capacity and usage, 75 % stop rule | Rapid | Scramble (presence "parked at cap"), Burst |
| Run queue order (`docs/run-queue.md`) | Rapid | Burst |
| Schedule, occurrence, run, run history | Burst | Scramble (profile activity), Rapid (actual vs planned) |
| Messages and reports (issue #2, agent chat) | Scramble | Rapid (links) |

## Cross-links

- A person in Scramble → **Workload in Rapid** and **Schedule in Burst**.
- A task in Rapid → **Assignee in Scramble** and **Slot in Burst**.
- A run in Burst → **Agent in Scramble** and **Task in Rapid**.

## Shared rule

The repo files these apps mirror (`agents/`, `docs/run-queue.md`, `docs/app-roadmap.md`, `products/*/SPEC.md`, tickets) change only through Grant's planning sessions. So in each app's Run 1, edits are **drafts** in Shared. Write-back as a branch + pull request comes in a later run.
