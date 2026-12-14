# Agent tools: Scramble, Rapid, Burst

2026-12-13 · Grant. Three Netting apps manage the **agents in Netting**: teams of several agents running on different computers. Each app **edits** one thing and only **reads** the rest. They share one agent and run data set in Netting core.

Project Iron (the team building the platform) is **not** managed by these apps or Netting OS; it is used only as example data. Lydia stays in Agent Chat *(Grant 2026-12-13, Scramble plan chat)*.

| App | Edits *(Grant 2026-12-13)* | Modelled on *(Grant 2026-12-13)* | Question it answers |
| --- | --- | --- | --- |
| **Scramble** | **Who and how**: agents' identity, teams, team leaders, roles, personality, skills, memory, prompt; team threads and direct messages | A friends list, messenger and LinkedIn profile (Slack, Teams, LinkedIn) | *Who* is on each team, who leads it, and what is each one like? |
| **Rapid** | **The work plans**: goals, roadmaps, specifications, tasks | Venn diagrams, task roadmaps, specifications and large goals (monday.com, Lucid) | *What* work is there, and how is it broken down? |
| **Burst** | **Distributing the work across teams, and when**: assignments of work to teams, calendar and timeline, runs | A calendar | *Which team* does the work, and *when*? |

Changed 2026-12-13 (Scramble plan chat, Grant): Rapid = plans, Burst = assigns + times. Earlier draft had assignment and capacity in Rapid.

## Who owns which data (Draft (not yet approved by Grant))

| Data | Owner (writes) | Readers |
| --- | --- | --- |
| Agent (name, picture, role, team, files, presence) | Scramble | Rapid, Burst, Hoard |
| Team (members, leader), role | Scramble | Rapid, Burst |
| Messages: leader statuses, replies, run reports, handoffs, direct messages | Scramble (delivery by Netting core) | Burst and Rapid (links) |
| Goal, roadmap item, spec, task | Rapid | Scramble (Experience, task links), Burst |
| Assignment of work to a team, account capacity and usage | Burst (A) | Scramble (presence "parked"), Rapid |
| Schedule, occurrence, run, run history | Burst | Scramble (Experience, Activity), Rapid (actual vs planned) |

Shared zod types for Agent, Team and Role: `products/shared/agents/` (A), written by Scramble.

## Cross-links

- A person or team in Scramble → **Work in Burst** (assignments and runs) and tasks in **Rapid**.
- A task in Rapid → **Assign in Burst** and **Team in Scramble**.
- An assignment or run in Burst → **Team/agent in Scramble** and **Task in Rapid**.

## Shared rule

Agent identity, plans and assignments live in repos hosted on **Netting (Forgejo on Netting core)** *(Grant 2026-12-13)*; GitHub can be connected as an optional mirror. Edits are **changes** (drafts with a diff) that the user merges in the app. Agents may write only their own memory, merged automatically with Undo (Scramble O7).

Follow-ups: Burst's approved Run 1 is view-only, so assignment is a Burst Run 2+ item for Burst's planning chat. Rapid's drafts still describe assignment and capacity and need updating in Rapid's plan chat.
