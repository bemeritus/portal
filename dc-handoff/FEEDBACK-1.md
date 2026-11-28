# Feedback on build 1

Review of the first phase 1 build (`feedback/build-1-top-view.png`) against the room, the hand-drawn plan (`data/drawing-hand.png`) and the site photos (`data/photos/`). `SPEC.md` and `data/room.json` have been updated to match; where this file and an older implementation disagree, this file wins. Fix the items in order; each ends with how it will be checked.

## 1. Room data is wrong in three places

- **Cable tray**: there is no tray along the left wall. The only tray runs along the wall **behind the racks**, top 360 mm below the ceiling (`room.json` → `cable_tray`). Remove the left-wall tray from the seed and the scene.
- **Air conditioners are ducted units**, not wall splits. They hang on rods under the ceiling above the shelf (photos 02, 06). Seed them as `cooling` objects of subtype `ducted` (model unknown). Do not draw them as blue wall cassettes. The supply ducts seen on the photos are **not** modelled (team decision): remove them if the build has them.
- **Shelf is against the wall** (`z0 = 0`), so rack fronts move: `front_z` = 2250 / 2260 / 2220 / 2215 mm. Re-seed from the new `room.json`. Do not add anything else seen on the photos (UPS units, monitor, electrical box, controllers, chairs, lights) — team decision; remove such objects if the build has them.

Check: the 3D top view matches the drawing; no tray on the left wall; no ducts.

## 2. Not all measurements are shown

Every tape measurement on the hand drawing must be visible in Схема as a dimension, with the measured value (and range where two readings were taken):
- room length, width, height;
- the five gaps along x (53, 46.5, 44, 20, 149.5/150 cm);
- per rack: width (as measured: 60/60.5, 59.5/60, 60, 59.5/60), depth 100, height 204, aisle to the shelf (134, 135, 131, 130.5), gap behind to the wall (61, 55.5, 62.5, 63.5);
- shelf: length 453, depth 91, height 179.5/180;
- tray: 36 below the ceiling; air conditioners: lengths, gaps, offset from the right wall, gaps to the ceiling, height.

Where the model value differs from the tape value by more than 5 mm, show the tape value and mark the dimension (a small dot, colour from the warning token); the tooltip shows both values and the difference. Never replace a tape value with a computed one silently.

Check: every number on `drawing-hand.png` can be found in the Схема view of the seeded room.

## 3. Units

Add a unit switch **мм / см / м** (per user, saved with the user, default см) that applies to every displayed length: dimensions, ruler, panels, tooltips, capacity finder, exports except DXF (DXF stays in mm, the CAD convention). Formatting: mm integers; cm with up to one decimal (`60.5`); m with up to three decimals (`5.545`); ranges as `5.54–5.55 m`. The API stays in integer mm.

Check: switching units changes every length on screen without reload; values round-trip exactly.

## 4. Ruler measures the wrong thing

A user measured a gap that is 61 cm on the tape and got 66.1 cm, because the ruler took whatever surface point the ray hit. Replace it with a snapping ruler (SPEC §11.1):
- snap targets with distinct markers: vertex, edge midpoint, edge, face (perpendicular foot), object centre; the active snap is shown before clicking;
- **face-to-face mode** (default when both clicks land on faces): if the faces are parallel, the result is their perpendicular distance, drawn as a proper dimension line between them, regardless of where on the faces the user clicked;
- **object gap mode**: pick two objects (or an object and a wall) → the shortest clear distance between them in plan, with the axis it was measured along;
- in an orthographic top view, measurements are in the floor plane (height ignored) unless Alt is held;
- Shift locks to the nearest axis; the endpoints' coordinates are shown and can be typed;
- the result shows the snap types used, e.g. `face ⟂ face · 595 mm`.

Check (unit tests on the pure geometry + one Playwright test): face-to-face between r1's back face and the back wall returns the model value exactly (595 mm) no matter where on the faces the clicks land; object gap between r3 and r4 returns 200 mm.

## 5. Design

The build reads as a debugging view, not as the room. Required:
- **Схема**: calm. No dashed outline on every object. Assumed/photo values are not badged on every object; show them only when «Показать допущения» is on (one toggle in the toolbar, off by default) and always in the measurement status panel. Clearance warnings stay, but as a thin red floor zone with one label, not as large red blocks over the racks. Labels never overlap (decluttering by priority, as in the reference prototype).
- **Реалистичный** must look like the photos: white walls and ceiling, terracotta patterned tile floor, black powder-coated racks with honeycomb-perforated double doors (r2, r4) and glass doors (r1, r3; r1 is an open frame), black metal shelf with the white number plates, a wire mesh tray behind the racks, grey metal locker, fluorescent tube lights. Use the photos in `data/photos/` as the reference for colours and materials.
- The reference prototype (`reference/`) remains the reference for labels, dimension lines, panels and interaction; match its density and calm.
- Themes, fonts and panel layout: follow SPEC §10.1 and the mockups in `design/` (Main = Студия, Drawing = Чертёж, Light = Светлая, Catalog). The current build's fonts and colours are replaced by the theme tokens; numbers in Fira Mono with tabular figures.

Check: a side-by-side of photo 03 and the same camera angle in Реалистичный is recognisably the same room.

## 6. Review of calculations

Decision of the team: **no external expert reviews phases 3–5.** The results are an internal planning and visualisation tool. Remove the "who reviews" question. Instead, every formula ships with hand-computed test cases, every rule with a seed room that triggers it, and every result carries its inputs, formula and the "оценка/расчёт" label (SPEC §3.6, §17).

## Done when

Items 1–6 pass their checks, `just ci` is green, and the §17.1 checklist is updated.
