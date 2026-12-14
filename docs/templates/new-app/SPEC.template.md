# {{App}} — Feature Spec

{{date}} · Grant (plan chat). **Status: planning draft v1.** Decided items are marked *(Grant {{date}})*. Everything else is a recommendation, marked `Draft (not yet approved by Grant):` or (A) for an assumption; prototype-derived changes are marked (P). Questions only Grant can answer are numbered **O1–On** in `HANDOFF.md`. Tickets are not cut until they are answered.

## Goal

{{App}} is the {{what}} in the Netting ecosystem. {{Who uses it and the one question it answers.}} Like every Netting app it is self-owned, and its data lives only on the user's own Netting server.

**What {{App}} does**

| Item | Example | Shown as |
| --- | --- | --- |
| | | |

**Success criteria**

- {{measurable, e.g. opens in < 2 s on the tailnet}}
- Nothing leaves the Netting server: no Google, Apple or Microsoft service is in the data path

## Run 1 scope vs later

| | Run 1 (recommended) | Run 2+ |
| --- | --- | --- |
| | | |

**Why this split:** {{reason}}

## {{Domain}} (what the app manages)

{{Definitions of the main things, with a table of kinds.}}

## Data model

Netting core owns this data unless noted. {{App}} reads and writes it through the API. Zod schemas live in `products/{{app}}/app/src/model/` and are shared with the fake server (A).

```ts
// {{Entity}}
```

## UI

Same shell as Collide: top tab bar, left sidebar, canvas, right sidebar, status bar. Inside Netting OS it sits above the lower taskbar.

```
┌──────────────────────────────────────────────────────────────┐
│ Tabs …                                                       │
├────────────┬───────────────────────────────┬─────────────────┤
│ Left       │ Canvas                        │ Right detail    │
└────────────┴───────────────────────────────┴─────────────────┘
```

**Views**, **Left sidebar**, **Right sidebar**, **Settings**: {{…}}

## Local and Shared

{{What Local vs Shared means for this app, per `docs/LOCAL-SHARED.md`.}}

## Integrations

| App | How | Run |
| --- | --- | --- |
| Jolt | Existing Jolt API: files and picker | 1 |
| Shatter | | |
| Burst | | |
| Distill | | |
| Frag | | |
| Hoard | | |

## Netting core APIs it needs

| Endpoint | Purpose | In Run 1 |
| --- | --- | --- |
| | | fake server |

## Tech stack

Same stack, shell and build as Collide: no new framework.

| Layer | Choice | Role |
| --- | --- | --- |
| App shell | Electron + React/TypeScript, the Collide shell (not Next.js) | Window, tabs, sidebars, settings, Local/Shared |
| Validation | zod | API contract, shared with the fake server |
| Live | WebSocket | Live status |
| Tests | Vitest, Playwright, Electron e2e (as Collide) | |
| Licence | AGPLv3 with dual licensing | Every dependency must be AGPL-compatible |

## Design system

Use Collide's `design-system/` unchanged, with {{App}}'s accent in place of the app accent.

- **Icon**: {{one-liner}}; `design/app-icons/{{App}}/` (`white-on-{{color}}/`, `black-on-transparent/`); Draft until Grant marks it complete. Colored outside the app; `currentColor` inside.
- **Accent**: {{hex}}.
- **Status colours** (A): {{…}}
- **Prototype**: the clickable prototype in `products/netting/desktop/apps/{{app}}/` is the build reference. Reference specs are written against it before code.

## Storage

{{What the app stores itself (view settings in `settings.json`) vs what Netting core and Jolt store.}}

## Security

{{Secrets, permissions, what never syncs, audit.}}

## Acceptance criteria

Run 1 is Done when every row passes on the run branch against the fake Netting server, and the Windows rows pass on Grant's PC.

| # | Criterion | Check |
| --- | --- | --- |
| A1 | App starts from the Collide shell as {{App}} (name, icon, accent), with Local/Shared in the sidebar | Electron e2e |
| … | | |
| An-2 | No network call leaves the tailnet / fake server host (no CDN fonts, no Google/Apple/Microsoft endpoints) | e2e network log |
| An-1 | Every UI element uses design-system tokens and components; screenshots match the prototype within 2 % | Reviewer + `pnpm ref` |
| An | Hoard can read the same contract endpoints (contract test only) | Contract test |

## Build phases

| Phase | Deliverable | Done when |
| --- | --- | --- |
| 1. | | |

**Out of scope (Run 1):** {{…}}

## Open questions

See `HANDOFF.md` → **Open decisions for Grant (O1–On)**.
