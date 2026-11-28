# Server room module (DC) — specification

A module of the tech department's internal platform (Rust/Axum/SQLx/PostgreSQL + React/Vite/TypeScript). It grows in phases from an exact record of the existing server room into a **server room designer**: build any room from a catalog of racks, cooling, power and cabling equipment, and have the system compute heat, cooling, power and cable routes and warn about bad decisions.

This document is the contract. `PROMPT.md` says which phase to build now. `reference/` holds a working single-page prototype that shows the intended behaviour and look; its structure is not to be copied (see §16).

---

## 1. Users and needs

| Need | Example |
|---|---|
| Find equipment | "Where is the client's DELL R740?" → search, the camera flies to the rack, the door opens, the device is highlighted |
| Plan placement | "Where can a 2U, 450 W server go?" → racks with a free contiguous 2U range and power headroom |
| Keep the record | Add, move, remove a device or object; every change is attributed and reversible |
| Design a room | Draw a new room, place racks, cooling, UPS, raised floor and trays from a catalog |
| Check the design | "Can these air conditioners cool this load with one unit failed?", "What breaker and cable does this rack need?", "How long is each cable run?" |
| Brief people | Export a plan (DXF/PNG), rack elevations, inventory and bill of materials |
| Watch the room (later) | Temperature, humidity, power quality from sensors |

Users are engineers of one company. Desktop first; usable on a tablet.

## 2. Phases

Each phase is accepted before the next one starts. Schema for later phases may be sketched, not migrated, except where §4 says a phase 1 table must already be general.

| Phase | Content | Accepted when |
|---|---|---|
| **1. Core** | Tool permissions (§5), three UI languages (§6), multi-room data model built on a catalog (§4), the existing room seeded, read-only catalog browser with 3D previews (§11.3), devices by U, shelf cells, 3D view with modes Схема / Реалистичный / Заполнение / Мощность, editing of existing objects, search, capacity finder, history, audit, exports, CSV import | §17.1 checklist |
| 2. Room designer | Create rooms (polygon floor plan, height, raised floor, suspended ceiling, doors, windows, columns), catalog management UI, place any catalog item from a palette, copy a room as a template | §17.2 |
| 3. Engineering calculations | Heat load, cooling capacity with redundancy, comfort vs precision cooling rules, UPS load and runtime, electrical load per phase/feed, breaker and cable sizing (advisory), rules engine with warnings (§12) | §17.3 |
| 4. Cable routing | Routing network (trays, raised floor, ladders), automatic shortest valid routes, separation and fill rules, lengths with slack, bill of materials (§13) | §17.4 |
| 5. Airflow visualisation | Model-based picture of where air goes (plenum, room), per-rack efficiency readable at a glance, recirculation and bypass, labelled as a model (§14) | §17.5 |
| 6. Telemetry | Not scheduled: the platform will not be integrated with monitoring for now. Design notes in §15. | — |

## 3. Principles

1. **The server is the source of truth.** No data only in the browser. `localStorage` for UI preferences only.
2. **Millimetres and watts, integers, in storage and the API.** Display is switchable per user between мм / см / м (default см): mm as integers, cm with up to one decimal, m with up to three; ranges as `5.54–5.55 m`. DXF stays in mm.
   Storage: All lengths `INTEGER` mm, powers `INTEGER` W, airflows `INTEGER` m³/h, angles `rotation_deg IN (0, 90, 180, 270)` in phase 1 (free angle may come in phase 2 for non-rack objects).
3. **Provenance is data.** Every measured room dimension carries `src ∈ {measured, range, derived, assumed, photo}` with optional `min`/`max` (shape in `data/room.json`). Ranges show as `5540–5550`. Values that are assumed or taken from photos are listed in a "measurement status" panel and marked in the 3D view only while «Показать допущения» is on (off by default). Where the model differs from a tape measurement by more than 5 mm, the dimension shows the tape value with a warning dot and both values in its tooltip; a tape value is never silently replaced by a computed one.
4. **Every computed number says how it was computed.** Calculations (phases 3–5) show inputs, formula, assumptions and, for estimates, the uncertainty. Measured, calculated and simulated values never share one visual style.
5. **No invented content in production.** An empty rack is empty; a rack whose contents were never recorded says "contents not recorded". No decorative equipment.
6. **Advisory, not certified.** Electrical and cooling results are engineering aids. The UI says that breaker and cable choices must be checked by a qualified electrician against the selected rule set, and that airflow results come from a model.
7. **Pure algorithms, no AI.** Every calculation and recommendation is a deterministic algorithm: same input, same output; each result traces to a formula or a named rule with its inputs. No machine learning, no language models, no external services at run time.
8. **Follow the host codebase.** Its README is binding: auth extractors, `{"error": "…"}` responses, embedded migrations, `audit.rs` helpers on every change, permission checks in SQL, `api/types.ts` mirroring `models.rs`, `just ci` green.

## 4. Data model

### 4.1 Approach

Everything placed in a room is an **object** that instantiates a **catalog item**. Catalog items have a `kind` and typed properties. This holds from phase 1, so phase 2 adds UI and kinds, not a new schema.

Kind-specific properties are stored as `JSONB` but are **typed in Rust**: one `serde` struct per kind inside an enum, validated on every write; the TypeScript types are generated or hand-mirrored in `api/types.ts`. No free-form JSON reaches the database.

### 4.2 Kinds

| Kind | Phase | Key properties |
|---|---|---|
| `rack` | 1 | width, depth, height, units, U1 height above floor, door front/rear (`glass`, `perforated`, `solid`, `none`), max static load kg, cable entry (top/bottom) |
| `shelf` | 1 | width, depth, height, board heights, cells per board, cell numbering |
| `cooling` | 1 (data), 3 (calc) | subtype — comfort: `split_wall`, `split_cassette`, `split_floor_ceiling`, `ducted`; precision: `in_row` (stands in a rack row, takes hot air from the rear, blows cold air to the front), `precision_perimeter` (floor-standing cabinet at the room edge; discharge `upflow` or `downflow` into a raised floor, chosen per object), inverter yes/no, dimensions, rated total and **sensible** capacity W at stated indoor/outdoor conditions, derating table, airflow m³/h, supply and return openings (position, size, direction relative to the unit), electrical input W, EER, external static pressure (ducted), refrigerant, designed for 24/7 yes/no |
| `ups` | 2 (data), 3 (calc) | rating VA and W, power factor, phases in/out, efficiency curve, battery runtime table (load % → minutes), bypass |
| `pdu` | 2 | phases, rated A, outlets by type, metered/switched |
| `panel` | 2 | breakers (rating A, curve B/C/D, poles), incoming feed |
| `raised_floor` | 2 | height, tile size, tile kinds (solid, perforated with open area %, grate), max tile load |
| `cable_tray` | 1 (seed), 2 | width, height, type (tray, ladder, basket), max fill %, power or data |
| `duct` | 5 | air duct segments (cross-section, path under the ceiling) and outlets (position, size, direction); connected to a cooling unit's supply or return |
| `structure` | 1 | wall, column, door (width, height, hinge side, swing), window, safe, furniture — anything that occupies space |
| `sensor` | 6 | measured quantity, position |

Seeded in phase 1:
- from `data/room.json` (follows `data/drawing-hand.png`): the rack type 600 × 1000 × 2040 mm 42U (all four racks — team decision; measured widths kept as tape values for the dimensions), the colocation shelf against the wall, the door, the grey metal locker, the cable tray **along the wall behind the racks only**, the three existing air conditioners as **ducted** units of one catalog item «Канальный, модель не указана» (`NULL` capacity until a real model is assigned). Nothing else seen on the photos (supply ducts, UPS units, electrical box, controllers, chairs, lights) is seeded — team decision;
- from `data/catalog/cooling.json`: 20 real cooling units with capacities, airflows, dimensions and the source datasheet of each — 16 comfort units (Midea, Gree, Daikin inverter wall splits and ducted units) and 4 precision units (Vertiv Liebert CRV in-row 10/25/36 kW, Vertiv Liebert PDX perimeter 11 kW). Daikin and Vertiv publish sensible capacity; Midea and Gree do not (see §12.2).

### 4.3 Phase 1 schema (draft; adjust names to house style)

```sql
CREATE TABLE dc_rooms (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  floor_plan  JSONB NOT NULL,     -- polygon [[x,z],…] in mm, counter-clockwise; phase 1: rectangle
  height_mm   INTEGER NOT NULL CHECK (height_mm > 0),
  measurements JSONB NOT NULL,    -- provenance per dimension (room.json shape)
  settings    JSONB NOT NULL,     -- clearances, electrical rule set, voltages; typed in Rust
  revision    INTEGER NOT NULL DEFAULT 1,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dc_catalog_items (
  id           BIGSERIAL PRIMARY KEY,
  kind         TEXT NOT NULL,      -- one of §4.2
  manufacturer TEXT NOT NULL DEFAULT '',
  model        TEXT NOT NULL,
  width_mm     INTEGER NOT NULL, depth_mm INTEGER NOT NULL, height_mm INTEGER NOT NULL,
  props        JSONB NOT NULL,     -- typed per kind in Rust
  props_src    JSONB NOT NULL DEFAULT '{}',  -- per property: 'datasheet' | 'measured' | 'assumed', with a URL or note
  archived     BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (kind, manufacturer, model)
);

CREATE TABLE dc_objects (
  id           BIGSERIAL PRIMARY KEY,
  room_id      BIGINT NOT NULL REFERENCES dc_rooms(id) ON DELETE RESTRICT,
  catalog_id   BIGINT NOT NULL REFERENCES dc_catalog_items(id),
  name         TEXT NOT NULL,
  x0_mm        INTEGER NOT NULL,   -- footprint min corner
  z0_mm        INTEGER NOT NULL,
  y0_mm        INTEGER NOT NULL DEFAULT 0,   -- mounting height (wall/ceiling units, trays)
  rotation_deg SMALLINT NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0, 90, 180, 270)),
  instance     JSONB NOT NULL DEFAULT '{}',  -- per-object overrides allowed by the kind (e.g. door type of this rack)
  contents_known BOOLEAN NOT NULL DEFAULT false,  -- racks: false = "not recorded", distinct from "empty"
  note         TEXT NOT NULL DEFAULT '',
  UNIQUE (room_id, name)
);

CREATE TYPE dc_device_kind AS ENUM ('server','storage','switch','router','patch','ups','pdu','kvm','blank','other');

CREATE TABLE dc_devices (            -- equipment mounted in a rack by U
  id         BIGSERIAL PRIMARY KEY,
  rack_id    BIGINT NOT NULL REFERENCES dc_objects(id) ON DELETE RESTRICT,
  u_bottom   SMALLINT NOT NULL CHECK (u_bottom >= 1),
  u_height   SMALLINT NOT NULL CHECK (u_height >= 1),
  face       TEXT NOT NULL DEFAULT 'front' CHECK (face IN ('front','rear','both')),
  depth_mm   INTEGER,                 -- NULL = typical for kind
  kind       dc_device_kind NOT NULL,
  name       TEXT NOT NULL,
  owner      TEXT NOT NULL DEFAULT '', -- whose equipment: a client name or an internal service, free text (§18)
  serial     TEXT NOT NULL DEFAULT '',
  power_w    INTEGER CHECK (power_w >= 0),   -- NULL = unknown; never 0 for unknown
  power_src  TEXT CHECK (power_src IN ('nameplate','measured','estimated')),
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','reserved','planned','decommissioning')),
  note       TEXT NOT NULL DEFAULT ''
);
-- Devices on the same face never share a unit: enforce in the database (exclusion constraint on
-- int4range(u_bottom, u_bottom + u_height) per rack and face group with btree_gist, or a trigger).
-- 'both' conflicts with front and rear. A trigger also checks that rack_id points to an object of kind 'rack'
-- and that the range fits the rack's units.

CREATE TABLE dc_shelf_cells (
  shelf_id  BIGINT NOT NULL REFERENCES dc_objects(id),
  cell_no   SMALLINT NOT NULL,
  name      TEXT NOT NULL,
  owner     TEXT NOT NULL DEFAULT '',
  power_w   INTEGER CHECK (power_w >= 0),
  note      TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (shelf_id, cell_no)
);

CREATE TABLE dc_annotations (        -- notes pinned in 3D, saved camera views
  id        BIGSERIAL PRIMARY KEY,
  room_id   BIGINT NOT NULL REFERENCES dc_rooms(id),
  kind      TEXT NOT NULL CHECK (kind IN ('note','view')),
  payload   JSONB NOT NULL,
  author_id BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dc_room_revisions (     -- full snapshot per committed change set (§8)
  room_id    BIGINT NOT NULL REFERENCES dc_rooms(id),
  revision   INTEGER NOT NULL,
  snapshot   JSONB NOT NULL,
  author_id  BIGINT NOT NULL REFERENCES users(id),
  summary    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, revision)
);
```

### 4.4 Placement validity

Checked on the server in the write transaction and mirrored in the client for instant feedback:
- footprint inside the floor polygon; no overlap with other objects that occupy floor space (3D boxes for wall/ceiling units);
- no overlap with any door swing;
- **service clearance**: the free space that must stay in front of and behind a rack so that its doors open and equipment can be pulled out. Defaults per room: 1000 mm in front, 600 mm behind, both editable in room settings. A violation is a warning, not an error. With these defaults the current room gives rear warnings for racks 1 and 2 (570 and 560 mm by the model) — that is a true finding, not a bug.

## 5. Permissions: internal tools

The platform grants permissions per knowledge-base category. Tools are not categories, so add a second, independent permission family **«Внутренние инструменты»**:

```sql
CREATE TABLE user_tool_permissions (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool    TEXT   NOT NULL,   -- key from the registry below
  level   TEXT   NOT NULL CHECK (level IN ('use', 'edit')),
  PRIMARY KEY (user_id, tool, level)
);
```

Registry (a Rust enum; adding a tool = adding a variant):

| Key | Tool | Levels |
|---|---|---|
| `port_checker` | Port checker | `use` |
| `mail_tester` | Mail tester | `use` |
| `online_pinger` | Online pinger | `use` |
| `dns_checker` | DNS checker | `use` |
| `dc_room` | Server room (this module) | `use` = view rooms, search, export; `edit` = change rooms, objects, devices, catalog, restore revisions. `edit` implies `use`. |

Rules, consistent with the existing model:
- `allowed(user, tool, level) = user.is_admin OR grant(user, tool, level) OR (level = 'use' AND grant(user, tool, 'edit'))`.
- Re-read on every request; revoking takes effect immediately.
- A guard extractor per tool and level (e.g. `RequireTool<DcRoom, Edit>`), so a handler cannot run without the check.
- Admin UI: on the existing user admin page, a section «Внутренние инструменты» with one row per tool and checkboxes for its levels. Grant changes go to the audit log.
- Navigation shows a tool only to users who may `use` it.
- Implementing the four checker tools themselves is **not** part of this module; phase 1 only registers their keys so the admin UI and guards are ready for them.

`owner` fields may contain client names: no DC data, export or upload is reachable without `dc_room:use`. Before the first DC write endpoint ships, close two of the host README's "Known gaps" at least for this module: CSRF tokens on state-changing requests, and permission-scoped `/uploads` if DC ever stores files there.

## 6. Languages

The UI is switchable between **Русский, O'zbekcha (Latin script only), English**, per user, saved on the server with the user and applied without reload.
- If the platform has no i18n yet, introduce it for the whole frontend as a separate, first series of commits (one message catalog per language, keys not sentences, a typed `t()` with missing-key failures in CI). The DC module uses the same mechanism.
- Backend error messages are keys or are localized from the user's language; numbers and units formatted per locale (`5 545 mm` / `5,545 mm`).
- Exports (DXF text, PNG labels, CSV headers) use the exporting user's language. DXF stays Windows-1251 for Cyrillic; Uzbek Latin and English are ASCII-compatible except `ʻ`/`ʼ`, which map to `'`.
- Catalog data (manufacturer, model) is not translated; catalog property names are.

## 7. API

All under `/api/dc`, JSON, errors as `{"error": "…"}`. Phase 1 endpoints:

| Method | Path | Level |
|---|---|---|
| GET | `/rooms` | use |
| GET | `/rooms/{id}` — room, settings, measurements, objects with their catalog items, devices, cells, annotations, `revision` | use |
| POST | `/rooms/{id}/changes` — ordered list of operations applied atomically; one revision, one audit entry per operation | edit |
| GET | `/rooms/{id}/revisions`, `/revisions/{n}`, diff vs n-1 | use |
| POST | `/rooms/{id}/revisions/{n}/restore` — restore as a new revision | edit |
| GET | `/rooms/{id}/capacity?u=2&power_w=450&face=front` | use |
| GET | `/rooms/{id}/search?q=` | use |
| POST | `/rooms/{id}/import/devices?dry_run=true` then without | edit |
| GET | `/rooms/{id}/export/plan.dxf`, `/inventory.csv` | use |
| GET | `/catalog?kind=` | use |

Operations in `/changes` cover create/update/delete of objects, devices, cells, annotations. Phase 2 adds room and catalog operations.

**Concurrency.** Every change set carries the `revision` the client last saw. If the room moved on: `409` with the current revision; the client refetches, re-applies its pending operation if still valid, or asks the user. No silent last-writer-wins.

**Live updates.** Poll the room's revision every 15 s while the page is visible; switch to push if the platform gets SSE/WebSocket.

## 8. History and undo

- Client undo/redo (Ctrl+Z / Ctrl+Shift+Z) covers the user's own operations in this session by sending inverse operations as new changes. It never rewinds other people's changes.
- Server history mirrors the platform's document history: revisions with author, time, summary; show, diff against the previous revision, restore as a new revision.
- Every operation also goes to the platform audit log via `audit.rs`.

## 9. Frontend architecture

- Routes `/dc` (rooms) and `/dc/:roomId`; selection deep link in the hash: `#obj-<id>`, `#device-<id>`, `#cell-<shelf>-<n>`.
- **Engine outside React.** A TypeScript class `DcEngine` owns the three.js renderer, scene, camera, controls and loop. React owns panels, forms, lists and routing. Narrow typed interface: `setModel(room)`, `select(ref)`, `setMode(mode)`, events `onSelect`, `onHover`, `onMoveCommit`. Diff the model by id and patch scene objects; never rebuild the scene on React re-render.
- **One renderer per catalog kind** (`RackRenderer`, `CoolingRenderer`, …) behind a common interface, so phase 2 kinds plug in without touching the engine.
- three.js from npm, pinned. Post-processing only in modes that need it.
- Data through TanStack Query (already in the host app); optimistic updates for moves and edits, rolled back on `409`/error.
- **Pure model code** (geometry, polygons, collisions, clearances, unit math, capacity search, CSV parsing, DXF writing; later heat, power, routing) in framework-free modules with unit tests (Vitest). Calculations that the server must trust (phase 3+) are implemented once in Rust and either called through the API or compiled to WASM for the client — never two diverging implementations.
- Heavy computation (routing, airflow) in Web Workers or server jobs, never on the render thread.

## 10. 3D views and navigation

Modes are one switch in the top bar; each is a set of material, lighting and label rules over the same scene.

| Mode | Phase | Purpose | Rendering |
|---|---|---|---|
| **Схема** (default) | 1 | positions and sizes | flat neutral materials, ortho top or iso, no shadows, every tape measurement as a dimension, high-contrast labels without overlaps; calm — no outlines or badges on every object; assumed values only with «Показать допущения»; clearance violations as a thin red floor zone with one label |
| **Реалистичный** | 1 | recognise the room — must look like `data/photos/` (white walls, patterned terracotta tiles, black racks with honeycomb-perforated or glass doors, black shelf with white number plates, wire mesh tray, grey locker, tube lights) | PBR materials (powder-coated steel, glass doors with transmission, perforated mesh via alpha texture), image-based lighting from a bundled HDR, soft shadows, ambient occlusion, device fronts by kind, status LEDs, emissive ceiling lights; labels on hover/selection only |
| **Заполнение** | 1 | free space | racks coloured by used U %, free contiguous ranges highlighted; device status styles |
| **Мощность** | 1 | power load | racks coloured by Σ `power_w` against the rack budget; unknown power hatched, never shown as zero |
| Тепло / Охлаждение | 3 | heat sources and cooling coverage | heat per rack as coloured columns, cooling units with capacity rings, warnings pinned in 3D |
| Кабели | 4 | routes | trays and floor paths with fill %, cable runs colour-coded power/data |
| Поток | 5 | airflow estimate | streamlines, temperature slices, plenum pressure map, always with an "оценка" badge and the model's stated uncertainty |

Navigation (present in the prototype; keep all): orbit/pan/zoom **towards the point under the cursor**, double-click to fly to an object, keyboard pan, perspective ↔ orthographic without losing framing, view cube, preset and saved views, walk mode with collision and click-to-walk, constant-size labels with priority decluttering, animated rack doors that open when a device inside is selected, hover tooltip, cursor coordinates in mm.

Performance: 60 fps on an integrated GPU (Intel UHD 620 class) at 1920×1080 in Схема, ≥ 40 fps in Реалистичный for a room of 40 racks. Instancing for repeated geometry, texture atlases for device fronts, GPU resources disposed on removal. `prefers-reduced-motion` disables camera tweens and blinking.

Every action is reachable by keyboard; focus is visible.

### 10.1 Themes

A theme is the visual skin of the whole module — colours, fonts, corner radii, panel style, 3D background, label and dimension colours. Layout, tools, data and shortcuts are identical in every theme. The user picks one in the top bar; the choice is stored per user (`user_settings.dc_theme`) and defaults to the host app's light/dark preference. All three ship:

| Theme | Character | Fonts (Google Fonts, OFL, full Cyrillic + Latin for UZ) | Key tokens |
|---|---|---|---|
| **Студия** | dark, like a professional 3D tool; floating translucent panels over a full-bleed viewport | UI and headings: Golos Text 400/500/600; numbers: Fira Mono | bg `#1b1c1f`, panel `rgba(32,33,37,.86)` + 14 px blur, text `#e4e5e8`, muted `#9a9ca3`, accent `#3d8bfd`, radius 10 |
| **Чертёж** | CAD sheet: off-white paper, 1 px black rules, no shadows or radii, docked panels, title block on the plan | UI: Fira Sans 400/500; headings and labels: Fira Sans Condensed 500/600 uppercase; dimensions: Fira Mono | bg `#f6f5f1`, line `#1b1b1b`, text `#141414`, accent `#c8321f` (selection, violations), radius 0 |
| **Светлая** | light, calm, rounded cards; the viewport sits in a card with a margin | Onest 400/500/600; numbers: Fira Mono | bg `#f2f2f5`, panel white 86 % + blur, text `#1d1d1f`, muted `#6e6e73`, accent `#0a84ff`, radius 14 |

Rules: fonts are self-hosted (bundled woff2, no request to Google at runtime); numbers always in the mono font with tabular figures; tokens live in one TS/CSS-variables file per theme and the 3D engine reads the same tokens (`DcEngine.setTheme(tokens)`), never hard-coded colours. Reference mockups for every theme and for the screens in §11.4 and §14.1 are in `design/` (PNG); they are the target for layout, density and typography, with example data.


## 11. Editing (phase 1) and room designer (phase 2)

### 11.1 Editing (phase 1)

- Modes: view / edit / ruler / note.
- Move objects on the floor with snapping to walls and neighbour edges (25 mm threshold) and a configurable grid (5, 10, 50, 100 mm). Arrows move 10 mm, Shift 100 mm; `R` rotates 90°.
- Live gap dimensions to the nearest obstacle in four directions; clearance zones as translucent floor areas, red when violated.
- Rack elevation editor (front and rear): click a free unit to add, drag to move within or between racks, resize by handle; inline validation; text mode accepting lines like `10-11 DELL R740 | 450 Вт | клиент X` (grammar: prototype `parseDev`).
- Capacity finder: U height, power, face → ranked list; picking one highlights the range and pre-fills the add form.
- Shelf cells: grid map, cells blocked by cooling units disabled.
- **Ruler** (snapping; the naive "whatever the ray hits" ruler gave 66.1 cm for a 61 cm gap):
  - snap targets with distinct markers, shown before the click: vertex, edge midpoint, edge, face (perpendicular foot), object centre;
  - face-to-face (default when both clicks land on faces): parallel faces give their perpendicular distance, drawn as a dimension between them, independent of where on the faces the clicks were;
  - object gap: pick two objects, or an object and a wall → shortest clear distance in plan and the axis it was measured along;
  - in an orthographic top view, measure in the floor plane unless Alt is held; Shift locks to an axis; endpoint coordinates are shown and can be typed;
  - the result names the snaps used (`face ⟂ face · 595 mm`) and uses the current display unit.
- **Automatic dimensions**: the selected object always shows its clear distances to the nearest object or wall in four directions, live while it moves (as in the prototype).

### 11.2 Room designer (phase 2)

- **New room**: draw the floor polygon on a grid with exact lengths typed per wall; height; optional raised floor (height, tile size) and suspended ceiling; doors, windows, columns on walls; every dimension carries provenance.
- **Catalog palette** grouped by section: Стойки, Охлаждение, Питание (ИБП, PDU, щиты), Фальшпол, Кабельные трассы, Конструкции. Drag an item into the room; it snaps to floor, wall or ceiling according to its kind.
- **Catalog management**: create and edit items with typed forms per kind, a source (datasheet link or "measured") per property, archive instead of delete when objects use the item.
- Copy a room as a template; place a group of racks as a row with a chosen aisle orientation.

### 11.3 Catalog browser

The catalog is browsed as **pictures of the equipment, not a list of names**. Phase 1 ships it read-only; phase 2 adds editing (§11).

**How each item looks — parametric models.** Every kind and subtype has a procedural 3D template built from the item's exact dimensions in mm and its properties, so any item, including ones added later, looks right without per-model files:

| Subtype | Template |
|---|---|
| `split_wall` | rounded body, front panel, lower louvre (supply) angled down, top grille (return), display window |
| `split_cassette` | square ceiling body with a panel, four louvres around a central return grille |
| `split_floor_ceiling` | low wide body, front louvre, rear/bottom return |
| `ducted` | rectangular box with supply and return flanges, hanger brackets, condensate outlet |
| `in_row` | rack-height cabinet of its width, perforated front (supply) and rear (return), fan modules visible behind the front, casters |
| `precision_perimeter` | floor cabinet with service panels; top grille (upflow) or bottom opening (downflow) per the object's discharge |
| `rack` | frame, door type, unit rails, cable entries; device fronts by kind (same renderer as the room) |
| `ups`, `pdu`, `panel`, `cable_tray`, `raised_floor`, `structure` | simple, recognisable templates of their kind (phase 2) |

Supply and return openings are part of the template, so the preview can show airflow arrows, and the airflow model (§14) uses the same openings.

Optional realism per item (phase 2): attach photos or a glTF/GLB model (≤ 5 MB, validated on upload, stored behind `dc_room` permissions). Manufacturer CAD/BIM files may be used only where their licence allows; the item records the file's source. When a model is attached, the preview can switch between it and the parametric template; calculations always use the catalog numbers, never the mesh.

**Browser UI**:
- sections as in the designer palette (Стойки, Охлаждение, Питание, Фальшпол, Кабельные трассы, Конструкции), each as a grid of cards;
- a card: a 3D thumbnail of the item at a fixed three-quarter angle, brand and model, three key numbers for its kind (cooling: sensible kW, airflow m³/h, W × D × H), badges (Прецизионный / Комфортный, 24/7, Инвертор, «нет явной холодопроизводительности»);
- filters: section, subtype, brand, capacity range, width; sort by capacity, size, brand; text search;
- a detail view: rotatable 3D preview with dimension arrows in mm and animated supply/return arrows, a scale reference (a 42U rack and a 1.75 m figure outline beside it), the full specification table with provenance of each value and source links, a "Поставить в комнату" button (phase 2);
- compare up to three items side by side, with their previews at the same scale.

Thumbnails are rendered in the browser from the template (one shared offscreen renderer), cached for the session; nothing is downloaded from manufacturers at run time.

### 11.4 Meta functions

Small features that make the tool fast to use daily. Phase in brackets; each one is a thin layer over the data model, no new kinds.

- **Command palette ⌘K / Ctrl+K** (1): one input for objects (racks, devices by hostname/serial/owner, cells) and actions (open rack, find free space, highlight client, save view, compare with revision, print QR labels, switch mode/theme/unit). Fuzzy search, keyboard only, actions with parameters via Tab. Replaces the plain search box. Mockup: `design/Meta.png`.
- **Highlight by owner/client** (1): pick an `owner`; their devices are coloured, everything else dimmed; a chip in the viewport shows the filter and count and clears it.
- **Saved views and deep links** (1): camera, mode, filters and selection stored as a named view per room (personal or shared); the URL carries the same state, so a link opens exactly what the sender saw.
- **QR labels** (1): printable A4 PDF of labels for a rack's devices or a shelf's cells; each QR is a deep link to the object.
- **History timeline** (2): a scrubber over room revisions (from §8 audit); dragging it shows the room at that revision; «Наложить» draws changed objects of the chosen revision as ghosts over the current state, «Рядом» splits the view; each tick names the author and change.
- **Presence and soft locks** (2): avatars of users who have the room open and what they have selected; an object being edited by someone else is read-only for others with a banner, released on save, cancel or 10 min inactivity. Server: a presence channel (SSE or WebSocket) per room; locks are advisory, the revision check in §8 stays the source of truth.
- **Comments on objects** (2): threaded comments pinned to an object or a point in the room, visible as pins in 3D and plan, resolvable, with mentions.
- **Reservations** (2): reserve a U range or a cell for an owner with an expiry date; shown as hatched space; expired reservations are listed for cleanup.
- **Scenarios** (3): a copy of the room as a named draft variant ("перенос К2"), editable without affecting the live room, comparable with it (§14 compare), applied as one revision.
- **Reports** (3): PDF of the room — plan with dimensions, rack elevations, power and capacity tables — in the user's language.

## 12. Engineering calculations (phase 3)

All results show inputs, formula, assumptions and a link to the objects involved. All are recomputed on every change (fast, deterministic) and covered by unit tests with hand-computed cases.

### 12.1 Heat load

- IT heat ≈ Σ device electrical power (all consumed power becomes heat). Unknown `power_w` is reported as a gap, not treated as 0.
- Plus UPS losses `P_out · (1/η − 1)` at the actual load point of the efficiency curve, lighting, people (default 100 W each, count in room settings), and an optional envelope gain entered by the user.
- Output per rack, per row, per room, in W and BTU/h.

### 12.2 Cooling capacity

- Use **sensible** capacity: the part of cooling that lowers air temperature (the rest condenses moisture and does nothing for servers). Take it from the catalog when the datasheet gives it; otherwise `total × SHR`, where SHR is a room setting (default 0.7, from the 0.66–0.73 range of the Daikin units in the catalog), and mark the result as estimated. Derating tables are used when present; otherwise the result says it uses nominal values.
- Redundancy check: `Σ sensible − largest unit ≥ heat × margin` for N+1 (margin default 1.1, room setting). Also N, 2N.
- Airflow check: required IT airflow `Q[m³/h] = 3600 · P / (ρ · c_p · ΔT)` with ρ·c_p ≈ 1206 J/(m³·K) and ΔT from room settings (default 12 K, ≈ 250 m³/h per kW) against the sum of unit airflows.

### 12.3 Rules and warnings

A declarative rules engine: each rule has an id, severity, localized message, the objects it concerns, an explanation of *why*, and a suggested fix. Initial rules:

- comfort split units (`split_*`, not designed for 24/7) cooling IT load: warn about sensible heat ratio and duty cycle;
- cooling below load, or below load with the largest unit failed;
- cooling unit whose supply throw is blocked by an object within its stated throw distance, or whose supply points into a hot aisle / rack rear;
- racks in one room facing mixed directions so that exhaust of one row faces intakes of another (hot/cold aisle violation);
- perforated floor tile in a hot aisle or under a rack rear (phase 2 data);
- rack rear or front clearance below the room setting;
- rack power above its PDU rating or above a per-rack budget from room settings;
- UPS load above 80 % of rated W, or runtime below the room's required minutes;
- floor tile load exceeded by rack weight (raised floor);
- unknown power for devices in a rack (the computation is incomplete).

### 12.4 Electrical (advisory)

- Load per circuit, per PDU, per phase, per UPS, per panel, walking the power graph (phase 2 objects: panel → breaker → UPS → PDU → device PSUs, feeds A/B).
- Current: single-phase `I = P / (U · cos φ)`, three-phase `I = P / (√3 · U_LL · cos φ)`; phase imbalance reported.
- **Rule set**: selectable per room — ПУЭ (Правила устройства электроустановок, the CIS code applied in Uzbekistan) or IEC 60364 (the international standard). Each rule set is data: standard breaker ratings, ampacity tables by installation method, voltage-drop limits, continuous-load factor.
- Breaker: smallest standard rating ≥ design current × continuous-load factor (rule set), curve by load type.
- Cable cross-section: by ampacity for the installation method (rule-set tables) and by voltage drop `ΔU% = 2 · L · I · ρ / (S · U) · 100` (single-phase) within the rule set's limit, using route lengths from phase 4 when available.
- Output: a per-circuit table and a single-line diagram (SVG/DXF) for the room. Every page carries the advisory notice (§3.6).

## 13. Cable routing (phase 4)

- **Routing network** built automatically from the room: raised-floor cells (if the room has a raised floor), trays and ladders (graph along their centre lines, with vertical drops), rack cable entries (top/bottom per rack type). If there is no raised floor and no tray between two points, the router reports "no route" and suggests where a tray is missing — it never routes through the air.
- Requests: point-to-point (device port to device port, PDU to device, panel to UPS…), or bulk (every device in rack A to switch in rack B).
- Shortest valid path (A*) with constraints: power and data separation (distance from rule set, or separate trays), tray fill limit (cross-section of cables ≤ max fill %), bend radius at turns by cable type.
- Output: route in 3D, length = path + vertical drops + slack (rule set: per end and %), standard length to order, tray fill after placement, bill of materials (cables by type and length, trays, accessories).

## 14. Airflow visualisation (phase 5)

Goal: show **where the air goes and how well it serves the racks**, readable at a glance — no sensors and no live data. The picture comes from a physical model of the designed room; it is a model, and the UI labels it so, but it is computed by deterministic algorithms from the geometry and the catalog data, nothing else.

Model:
- **Raised-floor plenum** (if the room has one): 2D model of the plenum as a porous region; pressure field from cooling supply into the plenum and the tiles' open area; airflow out of each perforated tile.
- **Room air**: 3D grid (50–100 mm cells); solid cells for objects; boundary conditions from cooling supply/return openings (airflow from the catalog, supply temperature from room settings), rack intakes on the front and exhausts on the rear with flow `Q = P/(ρ c_p ΔT)` from the rack's power; heat from the rack's power at its exhaust. Solver: lattice-Boltzmann or a simple incompressible solver with a turbulence closure, in Rust compiled to WASM for a worker (or WebGPU), steady state, results cached per room revision.

What the user sees:
- streamlines and arrows coloured by temperature, with animated particles; slices (floor plane at a chosen height, vertical through each aisle); plenum pressure map and per-tile airflow;
- **per rack**: estimated intake temperature at three heights and a badge — green (all within 18–27 °C), yellow (above 27 °C, up to 32 °C), red (above 32 °C) — with the reason in words ("горячий воздух со стойки 3 возвращается на вход", "кондиционер 2 дует в потолок над рядом");
- **per room**: a one-line verdict and four numbers with one-sentence explanations — Rack Cooling Index (RCI-HI, share of intakes above the recommended maximum), Return Temperature Index (RTI, < 100 % = cold air bypasses the racks, > 100 % = hot air recirculates), recirculation %, bypass %;
- compare two variants of a room side by side (e.g. before/after moving an air conditioner).

### 14.1 Supply direction set by hand (deflectors)

The team has fitted metal deflector vanes to the air conditioners' supply grilles, so the direction of the air is **set by hand per object**, not taken from the catalog.

- Data (from phase 2; field exists in the object `props` from phase 1 so it can be filled early): `cooling` objects carry `supply_outlets: [{ id, label, pos_mm: {x,y,z} relative to the unit, size_mm: {w,h}, pitch_deg, yaw_deg, source }]`. `pitch_deg` 0…90 = angle below horizontal; `yaw_deg` −60…+60 = left/right of the unit's supply normal (negative = left as seen from behind the unit). `source` = `manual` | `catalog_default`. Defaults come from the catalog (§4.2) or the subtype default; once edited they are `manual`. Changes are normal edits with audit and revision.
- UI (phase 2, `edit` permission): selecting a cooling unit shows each outlet as an arrow (jet) in 3D and in plan; drag the arrow tip to aim it (snap 5°, Shift 1°), or type angles in the inspector; dials show the side view (pitch) and top view (yaw); presets Прямо / Вниз / Веер / Своё; a toggle changes all outlets of the unit together. Mockup: `design/Airflow.png`.
- Jet preview (phase 2): a simple deterministic free-jet sketch — a cone along the set direction with a slight downward bend for cold air, length = nominal throw from the catalog (or 1.5 m if unknown) — labelled «условно». It shows direction and rough reach only, never speed or temperature.
- Use: phase 3 rule "supply blows into a rack rear / hot aisle / blocked within throw" (§12.3) uses these angles; phase 5 solver uses them as inlet boundary conditions.

Inputs needed: for each cooling unit, supply and return opening positions and direction (§14.1 for direction) (catalog; where a datasheet gives none, the subtype's default applies — wall split: return over the top, supply from the lower front louvre angled down; ducted: supply and return grilles placed per object as part of its duct layout), airflow (catalog), supply temperature (room setting, default 18 °C); rack front/rear openness (door types are recorded).

## 15. Telemetry (phase 6, not scheduled)

The platform will not be integrated with monitoring for now. When it is: sensors become objects of kind `sensor`; readings stay in the monitoring stack that feeds Grafana; the DC backend queries it server-side; stale data is shown as stale. Minimum sensor set for the current room: rack inlet temperature at three heights per rack, supply/return per cooling unit, two humidity points, leak sensors under cooling units, door contact, input power quality on the main feed.

## 16. The reference prototype

`reference/` is the single-page prototype (plain JS, three.js r128 bundled, no build, units in cm). Take behaviour, look and algorithms; do not keep its architecture.

| Prototype file | Take | Do not take |
|---|---|---|
| `js/core.js` | coordinate system, unit formula, device-list grammar, collision/snap/clearance math, import normalization | globals on `window.SR`, cm, `localStorage` |
| `js/items.js` | device front textures by kind, LED instancing, door animation, outline highlight, plan dimension sets | decorative random equipment |
| `js/camera.js` | zoom-to-cursor, ortho/persp switch preserving framing, walk with collision, CSS `matrix3d` view cube | |
| `js/scene.js` | label decluttering, constant-size sprite labels, dimension lines with ticks | hand-placed lamps/chairs from photos |
| `js/tools.js` | picking order (devices before rack bodies; doors pickable only when closed), ruler corner snapping | |
| `js/dxf.js` | the DXF R12 writer and its Windows-1251 encoding (passes `ezdxf` audit) | — |
| `js/io.js` | plan/elevation PNG drawing, CSV format | page-storage sync |
| `js/ui.js` | panel content and wording | DOM built by hand |

Run with any static server, e.g. `python3 -m http.server -d reference 8080`.

Exports: **DXF** contains geometry and dimensions only (no notes, ruler marks, title block or invented details — team decision). DWG is not produced: writing DWG reliably needs the commercial ODA SDK; DXF opens in AutoCAD/nanoCAD/BricsCAD/LibreCAD and is saved as DWG there. Generate exports on the server where possible so they are testable without a browser.

## 17. Acceptance

### 17.1 Phase 1

- [ ] Migrations create the schema; seed from `data/room.json` creates the room, catalog items and objects at the given positions (verified against `room.json` within 1 mm).
- [ ] `user_tool_permissions` exists with the five registry keys; admin page section «Внутренние инструменты» grants and revokes; changes audited.
- [ ] Without `dc_room:use`: `403` on every `/api/dc` route, no menu item, no export reachable. With `use` only: every write returns `403`.
- [ ] Language switch RU / UZ (Latin) / EN works across the DC module without reload; no missing keys (CI check).
- [ ] Overlapping devices on the same face fail in the database even with the API check bypassed.
- [ ] Two browsers editing one room: the second write gets `409`; the UI recovers without losing input.
- [ ] Own undo/redo across object moves and device edits; history page with diffs; restore creates a new revision.
- [ ] Capacity finder correct on hand-made cases (tests).
- [ ] CSV import dry-run diff, atomic apply.
- [ ] DXF export passes `ezdxf` audit and opens in LibreCAD; geometry matches `room.json` within 1 mm.
- [ ] Four phase 1 modes render; performance budget met on the reference laptop.
- [ ] Assumed values marked in 3D and listed in the measurement status panel.
- [ ] Every tape measurement on `data/drawing-hand.png` is visible as a dimension in Схема; differences above 5 mm between model and tape are marked.
- [ ] Unit switch мм / см / м changes every displayed length without reload.
- [ ] Ruler: face-to-face between rack r1's back face and the back wall returns 595 mm wherever on the faces the clicks land; object gap r3–r4 returns 200 mm (unit tests + one Playwright test).
- [ ] No cable tray on the left wall; air conditioners are ducted units under the ceiling above the shelf; no ducts are drawn.
- [ ] Реалистичный view from the camera position of photo 03 is recognisably the same room.
- [ ] Catalog browser shows all 20 seeded cooling units as 3D cards with filters; the detail view's dimensions match the catalog in mm; in-row and perimeter units are visibly different from comfort units.
- [ ] `just ci` passes.

### 17.2–17.5 Later phases

Written when the phase starts. Each must include hand-computed test cases for every formula and a test room in the seed data that triggers every rule at least once. There is no external expert review (team decision): results are an internal planning and visualisation tool and always show their inputs, formula and the «оценка» / «расчёт» label.

## 18. Decisions and open questions

Decided:
- UI languages: Russian, Uzbek (Latin script only), English, switchable per user.
- Permissions: a separate family «Внутренние инструменты»; the server room is one of its tools, with levels `use` and `edit` (§5).
- Service clearance: 1000 mm front / 600 mm rear by default, editable per room (§4.4).
- Electrical rule set: ПУЭ and IEC 60364, selectable per room (§12.4).
- Cooling catalog: seeded from public datasheets — comfort units from Midea, Gree, Daikin; precision units from Vertiv (`data/catalog/cooling.json`); the current room's units stay "model not specified" until assigned.
- Catalog is browsed as 3D cards built from parametric templates; photos and glTF models per item are optional (§11.3).
- Airflow: a visualisation of where air goes and how efficient it is, from a model; no sensors, no live data (§14).
- No AI: all calculations and recommendations are deterministic algorithms (§3.7).
- Monitoring integration: not now (phase 6 unscheduled).
- Multiple rooms and sites: yes; the room designer is phase 2.
- Device `owner`: free text naming whose equipment it is (a client or an internal service). If a client registry appears later, add a nullable reference next to it; the text stays for history.

- Themes: three — Студия, Чертёж, Светлая — chosen per user; fonts Golos Text, Fira Sans / Fira Sans Condensed, Onest, numbers Fira Mono, self-hosted (§10.1).
- Air direction of each air conditioner is set by hand per outlet (deflectors fitted), §14.1.
- Review of calculations: no external expert; correctness is carried by hand-computed tests and reference rooms, and every result is labelled as an estimate or a calculation.

Open:
1. Position and size of the supply and return grilles of К1–К3, and the current deflector angles — to be measured and entered through the §14.1 UI once phase 2 ships; until then the subtype defaults apply and are shown as assumed.
