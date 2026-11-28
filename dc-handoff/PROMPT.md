# Prompt for the coding agent

You are adding a **server room module (DC)** to this repository: an internal platform with a Rust backend (Axum, SQLx, PostgreSQL) and a TypeScript frontend (React, Vite, TanStack Query).

Read, in this order, before writing code:
1. `README.md` of the repository — its conventions are binding (auth extractors, error shape, embedded migrations, audit helpers, permission checks in SQL, `api/types.ts` mirroring `models.rs`, `just ci`).
2. `dc-handoff/SPEC.md` — the specification. It is the contract.
3. `dc-handoff/data/room.json` — the room in millimetres with provenance of every number.
4. `dc-handoff/reference/` — a working single-page prototype. Run it with any static file server and use it to understand the behaviour and look. Take algorithms from it; do not copy its structure (SPEC §16 says what to take).

## Feedback files

Files `FEEDBACK-<n>.md` in `dc-handoff/` are review results of earlier builds. When asked to apply one, fix its items in order and run its checks; it overrides the earlier implementation, and `SPEC.md` stays the contract.

## Task

Implement **Phase 1 only** (SPEC §2; acceptance checklist in §17.1). Later phases are described so that phase 1 does not paint them into a corner — do not build them.

1. **Permissions family «Внутренние инструменты»** (§5): `user_tool_permissions`, the tool registry with all five keys, guard extractors, the admin UI section, audit. The four checker tools themselves are out of scope.
2. **Languages** (§6): RU / UZ (Latin) / EN switchable per user. If the platform has no i18n yet, add it for the whole frontend first, as its own series of commits.
3. **Data model** (§4): rooms, catalog items with kind-typed properties, objects, devices with the database-level no-overlap rule, shelf cells, annotations, revisions; seed from `data/room.json` and `data/catalog/cooling.json`.
4. **API** (§7) with revision-based conflict detection, history and audit (§8).
5. **Frontend** (§9–§11): three.js engine outside React, one renderer per catalog kind, modes Схема / Реалистичный / Заполнение / Мощность, navigation, phase 1 editing tools, the read-only catalog browser with 3D cards (§11.3), the three themes with self-hosted fonts (§10.1, mockups in `design/`), and the phase 1 meta functions — command palette, owner highlight, saved views/deep links, QR labels (§11.4).
6. **Exports and CSV import** (§16), DXF writer ported from `reference/js/dxf.js`.
7. Tests as in §17.1.

## Rules

- Lengths are integer millimetres, powers integer watts, everywhere in the database and API.
- Everything placed in a room is an object of a catalog item; kind-specific properties are typed in Rust (one serde struct per kind), never free-form JSON. The four existing racks are one catalog item, 600 × 1000 × 2040 mm, 42U.
- Never ship sample or decorative devices. An empty rack is empty; a rack whose contents were never recorded says so.
- Values whose provenance is `assumed` must be visually marked in the 3D view and listed in a measurement status panel.
- No `localStorage` for data. No third-party network requests from the browser.
- Keep pure model code (geometry, collisions, clearances, unit math, capacity search, CSV parsing, DXF writing) in framework-free modules with unit tests.
- Pin all new dependencies. Prefer what the repository already uses.
- Work in small, reviewable commits, one concern each. Keep `just ci` green after every commit.

## Stop and ask a human when

- a requirement in SPEC conflicts with the repository's existing code or conventions;
- you need a decision listed in SPEC §18 (open questions) to proceed;
- adding i18n platform-wide would touch more than the frontend's string handling (e.g. backend error format), or the user table needs a new column;
- a migration would alter or drop existing (non-DC) tables;
- you are about to add a dependency that is large (> 1 MB minified) or unmaintained.

## Deliverable

A branch with the phase 1 implementation, a short `docs/dc.md` (setup, permissions, how to edit the room geometry, how to import devices), and a checklist copied from SPEC §17.1 with each item ticked or explained.
