---
name: screenshots
description: Refresh the README screenshots in docs/ (every tab plus the Lattice Peony Mooncake recipe page). Use when asked to update, retake, or regenerate the site screenshots.
---

1. Make sure the site is served on port 8765: `curl -sf -o /dev/null http://localhost:8765/`. If not, start it in the background from the repo root: `python3 -m http.server 8765`.
2. Run `sh scripts/screenshots.sh`. It writes, at 1280×1000:
   - `docs/item.png` — `#item/Lattice%20Peony%20Mooncake`
   - `docs/recipes.png` — Recipes
   - `docs/ledger.png` — Ledger
   - `docs/minmax.png` — Minmax
   - `docs/faq.png` — FAQ
3. Open each PNG with the Read tool and check that it shows the loaded page, not a blank or loading screen. If one is blank, rerun the script once.
4. The README already embeds these five files, with `docs/item.png` first. If you add a page to the script, add its image to the README's Screenshots section too.
5. Stop any server you started in step 1.
