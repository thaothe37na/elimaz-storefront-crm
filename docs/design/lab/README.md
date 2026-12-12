# Design lab "Thanh lịch tối giản · bản đầy đủ" (preset p10)

The approved lab the storefront is ported from (owner 03/11/2026). Copied here on 06/11/2026 from the lab session's
scratch folder so it is not lost; before that it lived only in a temporary folder.

- `elimaz-lab.before-p10.html` — the base lab page (its `<style>` holds the base shop rules).
- `src/full.css`, `src/full.js` — the "bản đầy đủ" layer on top.
- `python3 build.py` — builds `site/elimaz-lab.html`, the viewable lab (not committed).
- `node scripts/gen-lab-css.mjs` (from the app folder) — regenerates `src/styles/lab.css` from these files.

Change a lab rule here first, regenerate, then compare lab and web side by side (DESIGN.md §0, §6). Never edit
`lab.css` by hand.

Changes since the copy: 06/11 corner scale 2 / 8 / 14 / round (owner-approved mockup in
`reports/mockup-goc-bo-chu-12px`): odd badge/dot/bar radii set to round, toasts and dialogs 8px, sheet tops 14px, the
help box 8px.
07/11 audit: the card's second photo shows on hover only on devices that hover (a phone tap left it stuck).
