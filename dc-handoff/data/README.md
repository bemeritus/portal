# Data

| File | Units | What |
|---|---|---|
| `room.json` | mm | The room as measured, with provenance (`measured`, `range`, `derived`, `assumed`) for every number and a list of what to re-measure. Seed source. |
| `layout.json` | cm | Export of the prototype (format v2). Cross-check only; `room.json` wins. |
| `catalog/cooling.json` | mm, W, m³/h | 20 air conditioners from public datasheets, each with its source URL: comfort inverter wall and ducted units (Midea, Gree, Daikin) and precision units (Vertiv Liebert CRV in-row, Liebert PDX perimeter). Seeded into the catalog. |
| `inventory-template.csv` | — | Device import format. `;`-separated, UTF-8 with BOM. `kind`: server, storage, switch, router, patch, ups, pdu, kvm, blank, other. `face`: front, rear, both. `status`: active, reserved, planned, decommissioning. Empty `power_w` means unknown. The three rows are examples to delete. |

There is no real device inventory yet.
