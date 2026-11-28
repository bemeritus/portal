# Reference prototype

Single-page prototype of the server room view. Plain JavaScript, three.js r128 (bundled in `vendor/`), no build step, units in centimetres.

Run: `python3 -m http.server -d reference 8080` (or any static server), open http://127.0.0.1:8080.

It keeps data in the browser and, when hosted as a claude.ai page, in that page's storage. Neither applies to the module being built. See SPEC §13 for what to take from each file.
