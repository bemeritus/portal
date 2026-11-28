# dc-handoff

Everything needed to build the server room module (DC) into the tech department platform.

| | |
|---|---|
| `PROMPT.md` | What to give the coding agent. Phase 1 scope, rules, when to stop and ask. |
| `SPEC.md` | The specification: phases from the current room record to a room designer with heat, cooling, power, cable routing and airflow; data model, permissions, languages, API, 3D modes, acceptance, decisions and open questions. |
| `data/` | The room in millimetres with provenance (`room.json`), the hand-drawn plan with all tape measurements (`drawing-hand.png`), site photos as the visual reference (`photos/`), a cooling catalog from datasheets (`catalog/cooling.json`), the prototype's layout export, the device import template. |
| `FEEDBACK-1.md` | Review of build 1 with fixes and checks. Give it to the agent after the first build. |
| `feedback/` | Screenshots of reviewed builds. |
| `design/` | Target mockups for the three themes, the catalog, air direction and meta functions (SPEC §10.1, §11.4, §14.1). |
| `reference/` | The working prototype (plain JS + three.js). Behaviour and look to match; architecture not to copy. |

Put this folder at the repository root as `dc-handoff/`, then start the agent with the contents of `PROMPT.md`.

Before phase 1 is accepted, answer the open questions in `SPEC.md` §18 and re-measure the items listed in `data/room.json` → `remeasure`.
